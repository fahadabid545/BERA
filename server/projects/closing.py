"""Reminding a project's owner that it stops taking CVs soon: one email, a few days before the
close date (the platform's `projects.close_reminder_days`), unless the owner switched it off."""

from datetime import timedelta

from django.utils import timezone

from companies.models import Company, CompanyUser
from emailing.links import build_link
from notifications.kinds import PROJECT_CLOSING
from notifications.service import notify
from platform_settings.service import get_setting

from .models import Project


def remind_closing_projects(today=None):
    """Sends the reminders that are due. Returns how many emails went out."""
    today = today or timezone.now().date()
    last_day = today + timedelta(days=get_setting("projects.close_reminder_days"))
    closing = Project.objects.filter(
        status=Project.Status.ACTIVE,
        closes_on__gte=today,
        closes_on__lte=last_day,
        company__status=Company.Status.ACTIVE,
        created_by__status=CompanyUser.Status.ACTIVE,
    ).select_related("created_by")
    sent = 0
    for project in closing:
        sent += notify(
            project.company_id,
            PROJECT_CLOSING,
            f"{project.pk}:{project.closes_on.isoformat()}",  # a new close date is a new occasion
            [project.created_by],
            "project_closing",
            project=project.title,
            when=project.closes_on.strftime("%d %B %Y").lstrip("0"),
            link=build_link(f"/company/projects/{project.pk}"),
        )
    return sent
