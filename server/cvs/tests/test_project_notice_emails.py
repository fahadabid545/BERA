import pytest

from cvs.models import CvFile
from cvs.tests.test_processing import Tenant, make_plan
from cvs.tests.test_ranked_list import add
from emailing.models import OutgoingEmail
from notifications.progress import after_first_score, scoring_finished
from projects.models import ProjectNotice

pytestmark = pytest.mark.django_db


@pytest.fixture
def tenant():
    return Tenant(make_plan())


def subscribe(tenant, **choices):
    ProjectNotice.objects.create(
        company_id=tenant.company.pk, project=tenant.project, user=tenant.owner, **choices
    )


def mails(template):
    return list(OutgoingEmail.objects.filter(template=template))


class TestScoringFinished:
    def test_a_subscriber_is_told_once_when_nothing_is_left(self, tenant):
        subscribe(tenant, scoring_finished=True)
        cv = add(tenant, "a.pdf", 80)
        assert scoring_finished(cv) == 1
        assert scoring_finished(cv) == 0
        assert len(mails("project_scoring_finished")) == 1

    def test_nobody_is_told_while_a_cv_is_still_waiting(self, tenant):
        subscribe(tenant, scoring_finished=True)
        cv = add(tenant, "a.pdf", 80)
        add(tenant, "b.pdf", None, status="waiting", minutes=2)
        assert scoring_finished(cv) == 0

    def test_a_person_who_did_not_ask_is_not_told(self, tenant):
        subscribe(tenant, grade_a=True)
        assert scoring_finished(add(tenant, "a.pdf", 80)) == 0

    def test_more_scored_cvs_later_is_a_new_occasion(self, tenant):
        subscribe(tenant, scoring_finished=True)
        scoring_finished(add(tenant, "a.pdf", 80))
        assert scoring_finished(add(tenant, "b.pdf", 70, minutes=2)) == 1

    def test_nothing_is_sent_when_no_cv_was_scored(self, tenant):
        subscribe(tenant, scoring_finished=True)
        cv = add(tenant, "a.pdf", None, status="failed")
        assert scoring_finished(cv) == 0
        assert CvFile.objects.count() == 1


class TestGradeA:
    def test_a_subscriber_hears_of_a_grade_a_candidate_without_a_name(self, tenant):
        subscribe(tenant, grade_a=True)
        cv = add(tenant, "a.pdf", 95)
        after_first_score(cv.candidate, "A")
        (mail,) = mails("project_grade_a")
        assert tenant.project.title in mail.subject

    def test_a_lower_grade_sends_nothing(self, tenant):
        subscribe(tenant, grade_a=True)
        after_first_score(add(tenant, "a.pdf", 60).candidate, "B")
        assert mails("project_grade_a") == []

    def test_the_same_candidate_is_announced_once(self, tenant):
        subscribe(tenant, grade_a=True)
        candidate = add(tenant, "a.pdf", 95).candidate
        after_first_score(candidate, "A")
        after_first_score(candidate, "A")
        assert len(mails("project_grade_a")) == 1

    def test_a_person_who_did_not_ask_hears_nothing(self, tenant):
        subscribe(tenant, scoring_finished=True)
        after_first_score(add(tenant, "a.pdf", 95).candidate, "A")
        assert mails("project_grade_a") == []
