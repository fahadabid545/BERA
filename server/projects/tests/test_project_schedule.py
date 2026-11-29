from datetime import timedelta

import pytest
from django.utils import timezone

from companies.models import CompanyUser
from emailing.models import OutgoingEmail
from notifications.models import NotificationChoice
from projects.closing import remind_closing_projects
from projects.models import Project
from projects.service import PROJECT_CLOSED_CODE, uploads_block

pytestmark = pytest.mark.django_db


def today():
    return timezone.now().date()


def save(client, project, **body):
    return client.put(f"/api/company/projects/{project.pk}/preferences/", body, format="json")


def set_date(project, **fields):
    Project.objects.filter(pk=project.pk).update(**fields)
    project.refresh_from_db()


class TestCloseDate:
    def test_a_future_date_is_saved_and_can_be_cleared(self, owner, project):
        later = (today() + timedelta(days=10)).isoformat()
        assert save(owner, project, closes_on=later).json()["closes_on"] == later
        assert save(owner, project, closes_on=None).json()["closes_on"] is None

    def test_today_is_allowed(self, owner, project):
        assert save(owner, project, closes_on=today().isoformat()).status_code == 200

    def test_a_past_date_is_refused(self, owner, project):
        past = (today() - timedelta(days=1)).isoformat()
        response = save(owner, project, closes_on=past)
        assert response.status_code == 400 and "closes_on" in response.json()["error"]["fields"]

    def test_a_date_that_was_already_set_may_stay_after_it_passes(self, owner, project):
        set_date(project, closes_on=today() - timedelta(days=2))
        assert save(owner, project, closes_on=project.closes_on.isoformat()).status_code == 200

    def test_a_malformed_date_is_refused(self, owner, project):
        assert save(owner, project, closes_on="soon").status_code == 400

    def test_uploads_close_the_day_after_the_close_date(self, project):
        set_date(project, closes_on=today())
        assert uploads_block(project) is None
        set_date(project, closes_on=today() - timedelta(days=1))
        assert uploads_block(project)["code"] == PROJECT_CLOSED_CODE

    def test_a_project_without_a_close_date_never_closes(self, project):
        assert uploads_block(project) is None


class TestKeepCvsDays:
    def test_a_shorter_period_than_the_company_is_saved(self, owner, project):
        assert save(owner, project, keep_cvs_days=7).json()["keep_cvs_days"] == 7

    def test_a_longer_period_than_the_company_is_refused(self, owner, project):
        response = save(owner, project, keep_cvs_days=100_000)
        assert response.status_code == 400
        assert "keep_cvs_days" in response.json()["error"]["fields"]

    def test_zero_is_refused(self, owner, project):
        assert save(owner, project, keep_cvs_days=0).status_code == 400

    def test_it_can_be_cleared(self, owner, project):
        save(owner, project, keep_cvs_days=7)
        assert save(owner, project, keep_cvs_days=None).json()["keep_cvs_days"] is None


class TestClosingReminder:
    def closing_in(self, project, days):
        set_date(project, closes_on=today() + timedelta(days=days))

    def test_the_owner_is_reminded_once_inside_the_window(self, project):
        self.closing_in(project, 2)
        assert remind_closing_projects() == 1
        assert remind_closing_projects() == 0
        (mail,) = OutgoingEmail.objects.filter(template="project_closing")
        assert mail.to_address == project.created_by.email

    def test_nothing_is_sent_before_the_window(self, project):
        self.closing_in(project, 30)
        assert remind_closing_projects() == 0

    def test_nothing_is_sent_after_the_day_has_passed(self, project):
        self.closing_in(project, -1)
        assert remind_closing_projects() == 0

    def test_a_new_close_date_is_reminded_again(self, project):
        self.closing_in(project, 2)
        remind_closing_projects()
        self.closing_in(project, 3)
        assert remind_closing_projects() == 1

    def test_an_archived_project_is_not_reminded(self, project):
        self.closing_in(project, 2)
        set_date(project, status="archived")
        assert remind_closing_projects() == 0

    def test_a_person_who_switched_it_off_gets_nothing(self, project):
        self.closing_in(project, 2)
        owner = CompanyUser.objects.get(pk=project.created_by_id)
        NotificationChoice.objects.create(
            company_id=owner.company_id, user=owner, kind="project_closing", enabled=False
        )
        assert remind_closing_projects() == 0
