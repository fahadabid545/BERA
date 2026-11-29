"""The project's comparison list: the candidates shown side by side on the Compare tab.

Until someone changes it, the list is the project's best candidates (the default count, best AI
score first, rejected ones left out) and it follows the scores as they change. The first change
(adding or removing a candidate) saves that list as it stands, and from then on it is the team's
own: everyone who may open the project sees it and may add or remove candidates. Resetting
drops the saved list, which brings the default back.
"""

from uuid import UUID

from django.db import transaction
from django.db.models import F
from django.http import Http404

from platform_settings.service import get_setting
from projects.deletion import register_project_data
from projects.models import Project
from projects.service import require_editable

from .models import Candidate, CandidateScore, ComparisonEntry, ComparisonList


def _best_first(candidates):
    """Candidates ordered by AI score, best first; unscored ones last."""
    return candidates.order_by(
        F("score__score").desc(nulls_last=True),
        "cv_file__created_at",
        "cv_file__original_name",
        "pk",
    )


def default_ids(project):
    """The best scored candidates that are not rejected, as many as the default count."""
    best = (
        CandidateScore.objects.filter(company_id=project.company_id, candidate__project=project)
        .exclude(candidate__stage=Candidate.Stage.REJECTED)
        .order_by(
            "-score", "candidate__cv_file__created_at", "candidate__cv_file__original_name", "pk"
        )
        .values_list("candidate_id", flat=True)
    )
    return list(best[: get_setting("comparison.default_count")])


def is_customised(project):
    return ComparisonList.objects.filter(project=project).exists()


def candidate_ids(project):
    """The candidates on the list, best score first."""
    if not is_customised(project):
        return default_ids(project)
    members = Candidate.objects.filter(
        company_id=project.company_id, project=project, comparison_entries__isnull=False
    )
    return list(_best_first(members).values_list("pk", flat=True))


def _saved_list(project):
    """The saved list, created from the default the first time it is needed."""
    saved, created = ComparisonList.objects.get_or_create(
        project=project, defaults={"company_id": project.company_id}
    )
    if created:
        ComparisonEntry.objects.bulk_create(
            ComparisonEntry(
                company_id=project.company_id, comparison=saved, candidate_id=candidate_id
            )
            for candidate_id in default_ids(project)
        )
    return saved


def _locked_project(project_id, company_id):
    project = Project.objects.select_for_update().get(pk=project_id, company_id=company_id)
    require_editable(project)
    return project


def _asked_for(project, raw_ids):
    try:
        ids = list(dict.fromkeys(UUID(str(raw)) for raw in raw_ids))
    except ValueError:
        raise Http404 from None
    found = set(
        Candidate.objects.filter(
            company_id=project.company_id, project=project, pk__in=ids
        ).values_list("pk", flat=True)
    )
    if found != set(ids):
        raise Http404  # a candidate of another project is "not found", like everywhere else
    return ids


def add_candidates(project_id, company_id, actor, raw_ids):
    """Puts the candidates on the list; those already on it stay as they are."""
    with transaction.atomic():
        project = _locked_project(project_id, company_id)
        ids = _asked_for(project, raw_ids)
        _add(project, actor, ids)


def add_all(project_id, company_id, actor):
    """Puts every candidate of the project on the list, except the rejected ones."""
    with transaction.atomic():
        project = _locked_project(project_id, company_id)
        everyone = (
            Candidate.objects.filter(company_id=company_id, project=project)
            .exclude(stage=Candidate.Stage.REJECTED)
            .values_list("pk", flat=True)
        )
        _add(project, actor, list(everyone))


def _add(project, actor, ids):
    saved = _saved_list(project)
    already = set(saved.entries.values_list("candidate_id", flat=True))
    ComparisonEntry.objects.bulk_create(
        ComparisonEntry(
            company_id=project.company_id, comparison=saved, candidate_id=pk, added_by=actor
        )
        for pk in ids
        if pk not in already
    )


def remove_candidate(project_id, company_id, raw_id):
    """Takes a candidate off the list. A candidate who is not on it is "not found"."""
    with transaction.atomic():
        project = _locked_project(project_id, company_id)
        (candidate_id,) = _asked_for(project, [raw_id])
        saved = _saved_list(project)
        removed, _ = saved.entries.filter(candidate_id=candidate_id).delete()
        if not removed:
            raise Http404


def reset(project_id, company_id):
    """Drops the saved list, so the default (the best candidates) shows again."""
    with transaction.atomic():
        project = _locked_project(project_id, company_id)
        ComparisonList.objects.filter(project=project).delete()


def _remove_for_project(company_id, project_id):
    ComparisonList.objects.filter(company_id=company_id, project_id=project_id).delete()


register_project_data("ComparisonList", _remove_for_project)
