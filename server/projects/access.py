"""Who may open which project. A project is open to everyone in the company unless it is
restricted; then only the owners and the members chosen for it can open it. Anyone else gets
"not found", as for a project that does not exist, and the project is left out of every list,
search, chart and total they see.

The person is the one signed in to the current request (`request_context`); work that runs
without a person (background jobs) sees everything."""

from django.db import transaction

from activity import service as activity
from companies.models import CompanyUser
from core import request_context
from core.errors import form_error

from .deletion import register_project_data
from .models import Project, ProjectMember
from .service import require_editable


def hidden_project_ids():
    """The ids of the company's projects the signed-in member may not open (none for owners and
    when nobody is signed in). Worked out once per request."""
    context = request_context.current()
    viewer = context.get("viewer")
    if not viewer or viewer["role"] == CompanyUser.Role.OWNER:
        return frozenset()
    if "hidden_projects" not in context:
        context["hidden_projects"] = frozenset(
            Project.objects.filter(company_id=context["company_id"], restricted=True)
            .exclude(allowed__user_id=viewer["user_id"])
            .values_list("pk", flat=True)
        )
    return context["hidden_projects"]


def visible(queryset, field="project_id"):
    """The queryset without what belongs to a project the signed-in person may not open."""
    hidden = hidden_project_ids()
    return queryset.exclude(**{f"{field}__in": hidden}) if hidden else queryset


def access_of(project):
    chosen = ProjectMember.objects.filter(project=project).values_list("user_id", flat=True)
    return {"everyone": not project.restricted, "member_ids": sorted(chosen)}


def save_access(actor, project, everyone, member_ids):
    """Opens the project to everyone, or restricts it to the owners and the chosen members."""
    with transaction.atomic():
        project = Project.objects.select_for_update().get(pk=project.pk)
        require_editable(project)
        members = set(
            CompanyUser.objects.filter(
                company_id=project.company_id,
                pk__in=member_ids,
                role=CompanyUser.Role.MEMBER,
                status=CompanyUser.Status.ACTIVE,
            ).values_list("pk", flat=True)
        )
        if members != set(member_ids):
            raise form_error({"member_ids": "Choose active members of this company."})
        before = access_of(project)
        project.restricted = not everyone
        project.save(update_fields=["restricted", "updated_at"])
        ProjectMember.objects.filter(project=project).delete()
        if not everyone:
            ProjectMember.objects.bulk_create(
                ProjectMember(company_id=project.company_id, project=project, user_id=user_id)
                for user_id in sorted(members)
            )
        if before != access_of(project):
            activity.record(
                "setting_changed",
                company_id=project.company_id,
                actor=actor,
                target_kind="project",
                target_id=project.pk,
                details={"setting": "access"},
            )
    return project


def _remove_for_project(company_id, project_id):
    ProjectMember.objects.filter(company_id=company_id, project_id=project_id).delete()


register_project_data("ProjectMember", _remove_for_project)
