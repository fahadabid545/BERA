import uuid

import pytest
from django.db import connection
from django.test.utils import CaptureQueriesContext

from cvs import comparison_list
from cvs.models import Candidate, ComparisonEntry, ComparisonList
from cvs.tests.test_processing import Tenant, make_plan, set_setting
from cvs.tests.test_ranked_list import add
from projects.models import Project
from projects.tests.helpers import sign_in

pytestmark = pytest.mark.django_db


@pytest.fixture
def tenant():
    return Tenant(make_plan())


@pytest.fixture
def trio(tenant):
    return [add(tenant, f"{name}.pdf", score, minutes=index) for index, (name, score) in enumerate(
        [("a", 90), ("b", 70), ("c", 50)]
    )]  # fmt: skip


def url(tenant, tail=""):
    return f"/api/company/projects/{tenant.project.pk}/comparison/{tail}"


def names(response):
    return [item["file_name"] for item in response.json()["candidates"]]


def post(tenant, body, client=None):
    return (client or tenant.client).post(url(tenant), body, format="json")


def ids(*rows):
    return [str(row.candidate.pk) for row in rows]


class TestTheDefault:
    def test_an_empty_project_has_an_empty_list(self, tenant):
        body = tenant.client.get(url(tenant)).json()
        assert body["candidates"] == [] and body["customised"] is False

    def test_it_is_the_best_scored_candidates_best_first(self, tenant, trio):
        response = tenant.client.get(url(tenant))
        assert names(response) == ["a.pdf", "b.pdf", "c.pdf"]
        assert response.json()["customised"] is False
        assert [item["name"] for item in response.json()["requirements"]] == []

    def test_the_default_count_comes_from_the_settings(self, tenant, trio):
        set_setting("comparison.default_count", 2)
        assert names(tenant.client.get(url(tenant))) == ["a.pdf", "b.pdf"]

    def test_the_default_is_ten(self, tenant):
        for number in range(12):
            add(tenant, f"cv{number}.pdf", 10 + number, minutes=number)
        assert len(tenant.client.get(url(tenant)).json()["candidates"]) == 10

    def test_rejected_and_unscored_candidates_are_not_in_it(self, tenant, trio):
        add(tenant, "unscored.pdf", None)
        Candidate.objects.filter(cv_file=trio[0]).update(stage="rejected")
        assert names(tenant.client.get(url(tenant))) == ["b.pdf", "c.pdf"]

    def test_it_follows_the_scores_until_someone_changes_it(self, tenant, trio):
        newcomer = add(tenant, "d.pdf", 99, minutes=9)
        assert names(tenant.client.get(url(tenant)))[0] == newcomer.original_name

    def test_it_carries_the_side_by_side_figures(self, tenant, trio):
        first = tenant.client.get(url(tenant)).json()["candidates"][0]
        assert (first["score"], first["grade"], first["stage"]) == ("90.0", "A", "new")
        assert first["name"] == "J. E."


class TestAdding:
    def test_adding_saves_the_default_and_the_new_candidate(self, tenant, trio):
        set_setting("comparison.default_count", 1)
        response = post(tenant, {"candidate_ids": ids(trio[2])})
        assert response.status_code == 200
        assert names(response) == ["a.pdf", "c.pdf"]
        assert response.json()["customised"] is True

    def test_once_changed_it_no_longer_follows_the_scores(self, tenant, trio):
        post(tenant, {"candidate_ids": ids(trio[0])})
        add(tenant, "d.pdf", 99, minutes=9)
        assert "d.pdf" not in names(tenant.client.get(url(tenant)))

    def test_a_candidate_already_on_the_list_is_not_added_twice(self, tenant, trio):
        post(tenant, {"candidate_ids": ids(trio[0], trio[1])})
        post(tenant, {"candidate_ids": ids(trio[0])})
        assert ComparisonEntry.objects.count() == 3

    def test_there_is_no_upper_limit(self, tenant):
        rows = [add(tenant, f"cv{n}.pdf", 10 + n, minutes=n) for n in range(15)]
        response = post(tenant, {"candidate_ids": ids(*rows)})
        assert len(response.json()["candidates"]) == 15

    def test_the_list_is_shown_best_score_first_whatever_the_order_added(self, tenant, trio):
        set_setting("comparison.default_count", 1)
        response = post(tenant, {"candidate_ids": ids(trio[2], trio[1])})
        assert names(response) == ["a.pdf", "b.pdf", "c.pdf"]

    def test_a_candidate_not_scored_yet_can_be_added_and_comes_last(self, tenant, trio):
        pending = add(tenant, "pending.pdf", None, status="scoring")
        response = post(tenant, {"candidate_ids": ids(pending)})
        assert names(response) == ["a.pdf", "b.pdf", "c.pdf", "pending.pdf"]
        assert response.json()["candidates"][-1]["score"] is None

    def test_a_candidate_of_another_project_is_not_found_and_changes_nothing(self, tenant, trio):
        other = Tenant(make_plan())
        stranger = add(other, "theirs.pdf", 80)
        assert post(tenant, {"candidate_ids": ids(stranger)}).status_code == 404
        assert not ComparisonList.objects.exists()

    def test_one_unknown_candidate_refuses_the_whole_request(self, tenant, trio):
        response = post(tenant, {"candidate_ids": [*ids(trio[0]), str(uuid.uuid4())]})
        assert response.status_code == 404
        assert not ComparisonList.objects.exists()

    def test_add_all_puts_everyone_who_is_not_rejected_on_the_list(self, tenant, trio):
        Candidate.objects.filter(cv_file=trio[2]).update(stage="rejected")
        set_setting("comparison.default_count", 1)
        assert names(post(tenant, {"all": True})) == ["a.pdf", "b.pdf"]

    @pytest.mark.parametrize(
        "body",
        [
            {},
            {"candidate_ids": []},
            {"all": True, "candidate_ids": ["x"]},
            {"candidate_ids": ["x"]},
        ],
    )
    def test_the_request_must_name_candidates_or_ask_for_all(self, tenant, trio, body):
        response = post(tenant, body)
        assert response.status_code == 400
        assert not ComparisonList.objects.exists()

    def test_other_fields_are_refused(self, tenant, trio):
        assert post(tenant, {"all": True, "color": "red"}).status_code == 400


class TestRemoving:
    def test_removing_a_candidate_from_the_default_saves_the_rest(self, tenant, trio):
        response = tenant.client.delete(url(tenant, f"{trio[1].candidate.pk}/"))
        assert response.status_code == 200
        assert names(response) == ["a.pdf", "c.pdf"]
        assert response.json()["customised"] is True

    def test_a_removed_candidate_stays_off_when_the_scores_change(self, tenant, trio):
        tenant.client.delete(url(tenant, f"{trio[1].candidate.pk}/"))
        add(tenant, "d.pdf", 10, minutes=9)
        assert names(tenant.client.get(url(tenant))) == ["a.pdf", "c.pdf"]

    def test_the_list_can_be_emptied(self, tenant, trio):
        for row in trio:
            tenant.client.delete(url(tenant, f"{row.candidate.pk}/"))
        body = tenant.client.get(url(tenant)).json()
        assert body["candidates"] == [] and body["customised"] is True

    def test_a_candidate_not_on_the_list_is_not_found(self, tenant, trio):
        set_setting("comparison.default_count", 1)
        assert tenant.client.delete(url(tenant, f"{trio[2].candidate.pk}/")).status_code == 404

    def test_a_candidate_of_another_project_is_not_found(self, tenant, trio):
        other = Tenant(make_plan())
        stranger = add(other, "theirs.pdf", 80)
        assert tenant.client.delete(url(tenant, f"{stranger.candidate.pk}/")).status_code == 404

    def test_a_bad_identifier_is_not_found(self, tenant, trio):
        assert tenant.client.delete(url(tenant, "nonsense/")).status_code == 404

    def test_a_candidate_who_is_deleted_leaves_the_list(self, tenant, trio):
        post(tenant, {"all": True})
        Candidate.objects.filter(pk=trio[0].candidate.pk).delete()
        assert names(tenant.client.get(url(tenant))) == ["b.pdf", "c.pdf"]


class TestReset:
    def test_resetting_brings_the_default_back(self, tenant, trio):
        tenant.client.delete(url(tenant, f"{trio[0].candidate.pk}/"))
        response = tenant.client.post(url(tenant, "reset/"))
        assert response.status_code == 200
        assert names(response) == ["a.pdf", "b.pdf", "c.pdf"]
        assert response.json()["customised"] is False
        assert not ComparisonList.objects.exists()

    def test_resetting_an_unchanged_list_is_harmless(self, tenant, trio):
        assert tenant.client.post(url(tenant, "reset/")).status_code == 200


class TestWhoMay:
    def test_a_member_sees_the_same_list_and_may_change_it(self, tenant, trio):
        _, member = sign_in(tenant.company, "member")
        assert member.get(url(tenant)).status_code == 200
        assert post(tenant, {"candidate_ids": ids(trio[0])}, member).status_code == 200
        assert member.delete(url(tenant, f"{trio[1].candidate.pk}/")).status_code == 200
        assert member.post(url(tenant, "reset/")).status_code == 200

    def test_the_list_is_shared_with_the_owner(self, tenant, trio):
        _, member = sign_in(tenant.company, "member")
        member.delete(url(tenant, f"{trio[0].candidate.pk}/"))
        assert names(tenant.client.get(url(tenant))) == ["b.pdf", "c.pdf"]

    def test_nobody_signed_out_may_read_or_change_it(self, tenant, trio):
        from rest_framework.test import APIClient

        anonymous = APIClient()
        assert anonymous.get(url(tenant)).status_code == 401
        assert anonymous.post(url(tenant), {"all": True}, format="json").status_code == 401
        assert anonymous.delete(url(tenant, f"{trio[0].candidate.pk}/")).status_code == 401
        assert anonymous.post(url(tenant, "reset/")).status_code == 401

    def test_another_companys_project_is_not_found(self, tenant, trio):
        stranger = Tenant(make_plan())
        assert stranger.client.get(url(tenant)).status_code == 404
        assert stranger.client.post(url(tenant), {"all": True}, format="json").status_code == 404
        assert stranger.client.post(url(tenant, "reset/")).status_code == 404

    def test_another_companys_list_is_never_mixed_into_mine(self, tenant, trio):
        stranger = Tenant(make_plan())
        theirs = add(stranger, "theirs.pdf", 99)
        post(stranger, {"candidate_ids": ids(theirs)})
        assert names(tenant.client.get(url(tenant))) == ["a.pdf", "b.pdf", "c.pdf"]
        assert "theirs.pdf" not in str(tenant.client.get(url(tenant)).json())
        assert ComparisonList.objects.get().company_id == stranger.company.pk

    def test_an_archived_project_can_be_read_but_not_changed(self, tenant, trio):
        Project.objects.filter(pk=tenant.project.pk).update(status="archived")
        assert tenant.client.get(url(tenant)).status_code == 200
        assert post(tenant, {"all": True}).status_code == 409
        assert tenant.client.delete(url(tenant, f"{trio[0].candidate.pk}/")).status_code == 409
        assert tenant.client.post(url(tenant, "reset/")).status_code == 409


class TestProjectData:
    def test_the_list_goes_with_the_project(self, tenant, trio):
        post(tenant, {"all": True})
        comparison_list._remove_for_project(tenant.company.pk, tenant.project.pk)
        assert not ComparisonList.objects.exists()
        assert not ComparisonEntry.objects.exists()

    def test_the_query_count_does_not_grow_with_candidates(self, tenant, trio):
        with CaptureQueriesContext(connection) as small:
            tenant.client.get(url(tenant))
        for number in range(10):
            add(tenant, f"x{number}.pdf", 20 + number, minutes=20 + number)
        with CaptureQueriesContext(connection) as large:
            tenant.client.get(url(tenant))
        assert len(large) == len(small)
