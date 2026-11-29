import pytest

from core.tests.factories import make_company
from projects.models import Project
from projects.tests.helpers import sign_in

pytestmark = pytest.mark.django_db


def url(project):
    return f"/api/company/projects/{project.pk}/notices/"


class TestNotices:
    def test_nothing_is_asked_for_by_default(self, owner, project):
        assert owner.get(url(project)).json() == {"scoring_finished": False, "grade_a": False}

    def test_a_choice_is_saved_and_only_what_is_sent_changes(self, owner, project):
        owner.put(url(project), {"grade_a": True}, format="json")
        body = owner.put(url(project), {"scoring_finished": True}, format="json").json()
        assert body == {"scoring_finished": True, "grade_a": True}

    def test_each_person_has_their_own_choice(self, company, owner, project):
        owner.put(url(project), {"grade_a": True}, format="json")
        _, other = sign_in(company, role="member")
        assert other.get(url(project)).json()["grade_a"] is False

    def test_a_choice_can_be_switched_off_again(self, owner, project):
        owner.put(url(project), {"grade_a": True}, format="json")
        assert owner.put(url(project), {"grade_a": False}, format="json").json()["grade_a"] is False

    @pytest.mark.parametrize("body", [{"grade_a": "maybe"}, {"other": True}])
    def test_a_wrong_body_is_refused(self, owner, project, body):
        assert owner.put(url(project), body, format="json").status_code == 400

    def test_an_archived_project_cannot_be_changed(self, owner, project):
        Project.objects.filter(pk=project.pk).update(status="archived")
        assert owner.put(url(project), {"grade_a": True}, format="json").status_code == 409

    def test_another_company_gets_not_found(self, project):
        _, stranger = sign_in(make_company())
        assert stranger.get(url(project)).status_code == 404
