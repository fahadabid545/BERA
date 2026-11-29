"""The CV as text with the AI's evidence quotes marked, so a person sees where each requirement
was judged. The text is read again from the stored original (it is never kept), exactly as the AI
read it. Nothing is logged: the text is personal data and only travels in the answer."""

import re

import privatefiles
from core.errors import AppError
from privatefiles import StorageUnavailable, StoredFileMissing

from .models import RequirementResult
from .text_reading import read_text


def _pattern(quote):
    """The quote's words with any white space between them, ignoring case, so a line break or a
    double space in the CV does not hide it."""
    words = quote.split()
    return re.compile(r"\s+".join(re.escape(word) for word in words), re.IGNORECASE)


def _ranges(text, results):
    """(start, end, result) of each quote found, first match each, none overlapping an earlier
    one (the one that starts first wins)."""
    found = []
    for result in results:
        if not result.evidence.strip():
            continue
        match = _pattern(result.evidence).search(text)
        if match:
            found.append((match.start(), match.end(), result))
    kept, last_end = [], 0
    for start, end, result in sorted(found, key=lambda item: (item[0], -item[1])):
        if start >= last_end:
            kept.append((start, end, result))
            last_end = end
    return kept


def highlighted(candidate):
    """{"segments", "requirements", "unmatched"}: the CV text in pieces, each marked with the
    requirement whose evidence it is (or none), the requirements that were marked, and how many
    quotes could not be found in the text."""
    cv_file = candidate.cv_file
    try:
        data = privatefiles.read_file(cv_file.storage_key)
    except StoredFileMissing:
        raise AppError(
            "cv_file_missing", "This CV file is no longer available.", status_code=404
        ) from None
    except StorageUnavailable:
        raise AppError(
            "storage_unavailable", "The file could not be read. Try again soon.", status_code=503
        ) from None
    text = read_text(cv_file.file_type, data).text
    results = list(
        RequirementResult.objects.filter(candidate=candidate)
        .exclude(evidence="")
        .select_related("requirement")
        .order_by("requirement__position", "requirement__created_at")
    )
    ranges = _ranges(text, results)
    segments, cursor = [], 0
    for start, end, result in ranges:
        if start > cursor:
            segments.append({"text": text[cursor:start], "requirement_id": None})
        segments.append({"text": text[start:end], "requirement_id": str(result.requirement_id)})
        cursor = end
    if cursor < len(text):
        segments.append({"text": text[cursor:], "requirement_id": None})
    return {
        "segments": segments,
        "requirements": [
            {
                "id": str(result.requirement_id),
                "text": result.requirement_text,
                "verdict": result.verdict,
            }
            for _, _, result in ranges
        ],
        "unmatched": len(results) - len(ranges),
    }
