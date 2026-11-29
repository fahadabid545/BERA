"""Reading the text out of an uploaded job description file (PDF or Word): the same checks and
text reading as for CVs, for the Create project form and for replacing a project's file."""

from core.errors import form_error
from platform_settings.service import get_setting

from .file_checks import check_cv_file, check_name_and_size
from .text_reading import CvTextUnreadable, read_text


def read_description_upload(sent):
    """The text of an uploaded file and the file checks' notice. Returns (text read, notice, the
    file's bytes);
    a file that fails a check, or has no readable text, is refused as a mistake on `file`."""
    if problem := check_name_and_size(sent.name, sent.size):
        raise form_error({"file": problem.message})
    data = sent.read()
    checked = check_cv_file(sent.name, data)
    if checked.problem:
        raise form_error({"file": checked.problem.message})
    try:
        read = read_text(
            checked.file_type, data, max_characters=get_setting("projects.description_max_length")
        )
    except CvTextUnreadable as error:
        raise form_error({"file": error.message}) from error
    return read, checked.notice, data
