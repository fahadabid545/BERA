"""The emails a person asked for about one project (see `ProjectNotice`). Each person chooses
for themselves; nobody can read or change another person's choice."""

from django.db import transaction

from .deletion import register_project_data
from .models import ProjectNotice
from .service import require_editable

FIELDS = ("scoring_finished", "grade_a")


def notices_of(project, user):
    row = ProjectNotice.objects.filter(project=project, user_id=user.pk).first()
    return {name: bool(row and getattr(row, name)) for name in FIELDS}


def save_notices(project, user, values):
    """Saves what is in `values`; the rest stays as it was."""
    with transaction.atomic():
        require_editable(project)
        row, _ = ProjectNotice.objects.get_or_create(
            project=project, user_id=user.pk, defaults={"company_id": project.company_id}
        )
        changed = [name for name, value in values.items() if getattr(row, name) != value]
        for name in changed:
            setattr(row, name, values[name])
        if changed:
            row.save(update_fields=changed)
    return notices_of(project, user)


def subscribers(project_id, field):
    """The active people who asked for this kind of email about the project."""
    return [
        row.user
        for row in ProjectNotice.objects.filter(project_id=project_id, **{field: True})
        .select_related("user")
        .order_by("user_id")
        if row.user.status == row.user.Status.ACTIVE
    ]


def _remove_for_project(company_id, project_id):
    ProjectNotice.objects.filter(company_id=company_id, project_id=project_id).delete()


register_project_data("ProjectNotice", _remove_for_project)
