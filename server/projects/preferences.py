"""How a project's candidates are handled: small per-project choices the owner makes in the
project settings. Each is a plain column on the project; this module is the one place that reads
them for the screen and saves them, with the same log entry for every change."""

from django.db import transaction
from django.utils import timezone

from activity import service as activity
from core.errors import form_error

from .models import Project
from .service import require_editable

FIELDS = (
    "hide_contact_by_default",
    "auto_shortlist",
    "auto_reject_below",
    "labels",
    "closes_on",
    "keep_cvs_days",
)


def preferences_of(project):
    return {name: getattr(project, name) for name in FIELDS}


def _refuse_impossible(project, values):
    """A close date must not be in the past, and a project never keeps CVs longer than the
    company's retention period."""
    closes_on = values.get("closes_on")
    if closes_on and closes_on != project.closes_on and closes_on < timezone.now().date():
        raise form_error({"closes_on": "Choose today or a later date."})
    days = values.get("keep_cvs_days")
    longest = activity.retention_days(project.company_id)
    if days is not None and days > longest:
        raise form_error({"keep_cvs_days": f"Choose at most {longest} days, the company's period."})


def save_preferences(actor, project, values):
    """Saves the fields in `values` (any of FIELDS) and logs each one that really changed."""
    with transaction.atomic():
        project = Project.objects.select_for_update().get(pk=project.pk)
        require_editable(project)
        _refuse_impossible(project, values)
        changed = [name for name, value in values.items() if getattr(project, name) != value]
        for name in changed:
            setattr(project, name, values[name])
        if changed:
            project.save(update_fields=[*changed, "updated_at"])
            for name in changed:
                activity.record(
                    "setting_changed",
                    company_id=project.company_id,
                    actor=actor,
                    target_kind="project",
                    target_id=project.pk,
                    details={"setting": name},
                )
    return project
