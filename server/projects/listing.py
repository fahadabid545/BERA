"""The company's projects as a page: search, filter, sort and paging."""

from django.db.models import Count, F, Max
from django.db.models.functions import Lower

from core.personal_data import mask_name
from cvs.models import Candidate, CandidateScore
from plans.limits import CVS_PER_PROJECT, limit_for
from platform_settings.service import get_setting

from .access import visible
from .models import Project

SORTS = {
    "updated": ("-updated_at", "-id"),
    "title": (Lower("title").asc(), "-updated_at", "-id"),
    # Projects without a score sort last.
    "best_score": (F("best_score").desc(nulls_last=True), "-updated_at", "-id"),
}
STATUS_FILTERS = ("active", "archived", "all")
DEFAULT_SORT = "updated"
DEFAULT_STATUS = "active"


def with_figures(projects):
    """CV count and best score per project. The count is every CV of the project, the same
    number the per-project limit checks."""
    return projects.annotate(
        cv_count=Count("cv_files", distinct=True),
        best_score=Max("candidates__score__score"),
    ).select_related("created_by")


def company_labels(company_id):
    """Every label in use in the company, for choosing and filtering."""
    lists = visible(Project.objects.filter(company_id=company_id), "id").values_list(
        "labels", flat=True
    )
    return sorted({label for labels in lists for label in labels}, key=str.casefold)


def list_projects(
    company_id, *, search="", status=DEFAULT_STATUS, sort=DEFAULT_SORT, label="", page=1
):
    projects = visible(Project.objects.filter(company_id=company_id), "id")
    if status != "all":
        projects = projects.filter(status=status)
    if search:
        projects = projects.filter(title__icontains=search)
    if label:
        projects = projects.filter(labels__contains=[label])
    projects = with_figures(projects).order_by(*SORTS[sort])

    size = get_setting("projects.page_size")
    total = projects.count()
    first = (page - 1) * size
    capacity = limit_for(company_id, CVS_PER_PROJECT)
    shown = list(projects[first : first + size])
    stages = stage_counts([project.id for project in shown])
    tops = top_candidates([project.id for project in shown])
    return {
        "results": [
            describe(project, capacity, stages.get(project.id, {}), tops.get(project.id))
            for project in shown
        ],
        "page": page,
        "page_size": size,
        "total": total,
        "pages": max(1, -(-total // size)),
        "labels": company_labels(company_id),
    }


def stage_counts(project_ids):
    """For each project, how many candidates are at each stage (only stages that have any)."""
    counts = {}
    rows = (
        Candidate.objects.filter(project_id__in=project_ids)
        .order_by()
        .values_list("project_id", "stage")
        .annotate(total=Count("pk"))
    )
    for project_id, stage, total in rows:
        counts.setdefault(project_id, {})[stage] = total
    return counts


def top_candidates(project_ids):
    """For each project, its best scored candidate: key, masked name and score."""
    best = {}
    scores = (
        CandidateScore.objects.filter(candidate__project_id__in=project_ids)
        .select_related("candidate__cv_file__contact")
        .order_by("-score", "candidate__number")
    )
    for score in scores:
        candidate = score.candidate
        if candidate.project_id in best:
            continue
        contact = getattr(candidate.cv_file, "contact", None)
        best[candidate.project_id] = {
            "id": str(candidate.pk),
            "key": f"{get_setting('candidates.key_prefix')}-{candidate.number}",
            "name": mask_name(contact.name) if contact and contact.name else "",
            "score": float(score.score),
            "grade": score.grade,
        }
    return best


def describe(project, capacity, stages, top):
    """One project card: who made it, when, how many CVs it holds out of how many it can, where
    its candidates are and who leads."""
    return {
        "id": str(project.id),
        "key": project.key,
        "stage_counts": stages,
        "top_candidate": top,
        "title": project.title,
        "created_by": project.created_by.name,
        "created_at": project.created_at.isoformat(),
        "cv_count": project.cv_count,
        "cv_capacity": capacity,
        "best_score": None if project.best_score is None else float(project.best_score),
        "status": project.status,
        "labels": project.labels,
        "updated_at": project.updated_at.isoformat(),
    }
