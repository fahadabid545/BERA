import pytest
from rest_framework.test import APIClient

from core.tests.factories import make_company_user, start_session_for
from cvs.tests.test_processing import Tenant, make_plan
from cvs.tests.test_ranked_list import add
from projects.models import ProjectMember

pytestmark = pytest.mark.django_db


@pytest.fixture
def tenant():
    made = Tenant(make_plan())
    add(made, "a.pdf", 90)
    return made


def member_client(tenant):
    person = make_company_user(tenant.company, role="member")
    issued = start_session_for(
        user_id=person.pk, role="member", company_id=tenant.company.pk, kind="company"
    )
    return person, APIClient(HTTP_AUTHORIZATION=f"Bearer {issued.access_token}")


def restrict(tenant, *people):
    tenant.project.restricted = True
    tenant.project.save()
    for person in people:
        ProjectMember.objects.create(
            company_id=tenant.company.pk, project=tenant.project, user=person
        )


def project_url(tenant, tail=""):
    return f"/api/company/projects/{tenant.project.pk}/{tail}"


class TestHiddenFromMembers:
    def test_the_project_is_not_found_for_a_member_who_was_not_chosen(self, tenant):
        _, member = member_client(tenant)
        restrict(tenant)
        assert member.get(project_url(tenant)).status_code == 404
        assert member.get(project_url(tenant, "candidates/")).status_code == 404

    def test_a_chosen_member_still_reaches_it(self, tenant):
        person, member = member_client(tenant)
        restrict(tenant, person)
        assert member.get(project_url(tenant)).status_code == 200

    def test_owners_always_reach_it(self, tenant):
        restrict(tenant)
        assert tenant.client.get(project_url(tenant)).status_code == 200

    def test_an_open_project_is_reached_by_every_member(self, tenant):
        _, member = member_client(tenant)
        assert member.get(project_url(tenant)).status_code == 200

    def test_it_is_left_out_of_the_project_list_and_labels(self, tenant):
        _, member = member_client(tenant)
        tenant.project.labels = ["Secret"]
        tenant.project.save()
        restrict(tenant)
        body = member.get("/api/company/projects/").json()
        assert body["results"] == [] and body["labels"] == []

    def test_it_is_left_out_of_company_wide_candidates(self, tenant):
        _, member = member_client(tenant)
        assert member.get("/api/company/candidates/").json()["count"] == 1
        restrict(tenant)
        body = member.get("/api/company/candidates/").json()
        assert body["count"] == 0 and body["projects"] == []

    def test_it_is_left_out_of_the_dashboard(self, tenant):
        _, member = member_client(tenant)
        before = member.get("/api/company/dashboard/").json()
        assert before["counts"]["projects"] == 1
        restrict(tenant)
        after = member.get("/api/company/dashboard/").json()
        assert after["counts"]["projects"] == 0 and after["counts"]["scored"] == 0
        assert after["top"] == []

    def test_owners_still_count_it_in_the_dashboard(self, tenant):
        restrict(tenant)
        assert tenant.client.get("/api/company/dashboard/").json()["counts"]["projects"] == 1


class TestChangingAccess:
    def test_the_owner_restricts_the_project_to_chosen_members(self, tenant):
        person, member = member_client(tenant)
        _, other = member_client(tenant)
        body = tenant.client.put(
            project_url(tenant, "access/"),
            {"everyone": False, "member_ids": [person.pk]},
            format="json",
        ).json()
        assert body == {"everyone": False, "member_ids": [person.pk]}
        assert member.get(project_url(tenant)).status_code == 200
        assert other.get(project_url(tenant)).status_code == 404

    def test_opening_it_to_everyone_again_forgets_the_chosen_members(self, tenant):
        person, _ = member_client(tenant)
        restrict(tenant, person)
        body = tenant.client.put(
            project_url(tenant, "access/"), {"everyone": True}, format="json"
        ).json()
        assert body == {"everyone": True, "member_ids": []}
        assert not ProjectMember.objects.exists()

    def test_a_person_of_another_company_cannot_be_chosen(self, tenant):
        stranger = make_company_user(Tenant(make_plan()).company, role="member")
        response = tenant.client.put(
            project_url(tenant, "access/"),
            {"everyone": False, "member_ids": [stranger.pk]},
            format="json",
        )
        assert response.status_code == 400
        assert "member_ids" in response.json()["error"]["fields"]

    def test_a_member_may_not_read_or_change_it(self, tenant):
        _, member = member_client(tenant)
        assert member.get(project_url(tenant, "access/")).status_code == 403
        assert (
            member.put(
                project_url(tenant, "access/"), {"everyone": True}, format="json"
            ).status_code
            == 403
        )

    def test_the_change_is_logged_and_a_repeat_is_not(self, tenant):
        from activity.models import ActivityEntry

        person, _ = member_client(tenant)
        body = {"everyone": False, "member_ids": [person.pk]}
        tenant.client.put(project_url(tenant, "access/"), body, format="json")
        tenant.client.put(project_url(tenant, "access/"), body, format="json")
        entries = ActivityEntry.objects.filter(
            kind="setting_changed", details={"setting": "access"}
        )
        assert entries.count() == 1

    def test_a_wrong_body_is_refused(self, tenant):
        assert (
            tenant.client.put(project_url(tenant, "access/"), {}, format="json").status_code == 400
        )
