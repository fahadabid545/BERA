"""The bell: one notice for each email a person wanted, only their own, read in one go."""

from datetime import timedelta

import pytest
from django.utils import timezone
from rest_framework.test import APIClient

from core.tests.factories import make_company, make_company_user, start_session_for
from emailing.links import build_link
from notifications.kinds import PAYMENT_FAILED, SCORING_FINISHED
from notifications.models import InboxItem, NotificationChoice
from notifications.service import notify, prune_inbox
from platform_settings.models import PlatformSetting
from platform_settings.service import clear_cache

pytestmark = pytest.mark.django_db
URL = "/api/company/inbox/"


def sign_in(person):
    issued = start_session_for(
        user_id=person.pk, role=person.role, company_id=person.company_id, kind="company"
    )
    return APIClient(HTTP_AUTHORIZATION=f"Bearer {issued.access_token}")


@pytest.fixture
def company():
    return make_company()


@pytest.fixture
def person(company):
    return make_company_user(company, role="owner")


def occasion(company, people, kind=SCORING_FINISHED, key="k1"):
    return notify(
        company.pk,
        kind,
        key,
        people,
        "project_scoring_finished",
        project="A",
        link=build_link("/company/projects/p"),
    )


class TestWhatLandsInTheBell:
    def test_each_person_who_gets_the_email_gets_a_notice(self, company, person):
        other = make_company_user(company, role="member")
        occasion(company, [person, other])
        assert InboxItem.objects.filter(user=person).count() == 1
        assert InboxItem.objects.filter(user=other).count() == 1

    def test_someone_who_switched_the_kind_off_gets_nothing(self, company, person):
        NotificationChoice.objects.create(
            company=company, user=person, kind=SCORING_FINISHED, enabled=False
        )
        occasion(company, [person])
        assert InboxItem.objects.count() == 0

    def test_an_occasion_that_repeats_adds_nothing(self, company, person):
        occasion(company, [person])
        occasion(company, [person])
        assert InboxItem.objects.count() == 1


class TestReading:
    def test_the_bell_lists_the_latest_notices_with_the_kind_in_words(self, company, person):
        occasion(company, [person])
        body = sign_in(person).get(URL).json()
        assert body["unread"] == 1
        assert body["items"][0]["label"] == "Project scoring finished"
        assert body["items"][0]["read"] is False

    def test_newest_first(self, company, person):
        occasion(company, [person], SCORING_FINISHED, "a")
        occasion(company, [person], PAYMENT_FAILED, "b")
        kinds = [item["kind"] for item in sign_in(person).get(URL).json()["items"]]
        assert kinds == [PAYMENT_FAILED, SCORING_FINISHED]

    def test_how_many_are_listed_comes_from_the_setting(self, company, person):
        PlatformSetting.objects.create(key="inbox.page_size", value=2)
        clear_cache()
        for key in "abc":
            occasion(company, [person], SCORING_FINISHED, key)
        body = sign_in(person).get(URL).json()
        assert len(body["items"]) == 2 and body["unread"] == 3

    def test_marking_read_clears_the_count_and_keeps_the_notices(self, company, person):
        occasion(company, [person])
        client = sign_in(person)
        body = client.post(URL + "read/", {}, format="json").json()
        assert body["unread"] == 0 and body["items"][0]["read"] is True

    def test_an_empty_bell_is_empty(self, person):
        body = sign_in(person).get(URL).json()
        assert (body["unread"], body["items"]) == (0, [])

    def test_the_answer_names_the_refresh_delay(self, person):
        assert sign_in(person).get(URL).json()["refresh_seconds"] > 0

    def test_nobody_signed_in_is_refused(self):
        assert APIClient().get(URL).status_code == 401
        assert APIClient().post(URL + "read/", {}, format="json").status_code == 401


class TestOnlyYourOwn:
    def test_another_person_of_the_company_sees_none_of_it(self, company, person):
        other = make_company_user(company, role="member")
        occasion(company, [person])
        body = sign_in(other).get(URL).json()
        assert (body["unread"], body["items"]) == (0, [])

    def test_another_companys_person_sees_none_of_it_and_cannot_clear_it(self, company, person):
        occasion(company, [person])
        stranger = make_company_user(make_company(), role="owner")
        client = sign_in(stranger)
        body = client.get(URL).json()
        assert (body["unread"], body["items"]) == (0, [])
        client.post(URL + "read/", {}, format="json")
        assert InboxItem.objects.get(user=person).read_at is None

    def test_no_id_is_taken_from_the_request(self, company, person):
        occasion(company, [person])
        other = make_company_user(company, role="member")
        body = sign_in(other).get(URL + f"?user={person.pk}").json()
        assert body["items"] == []


class TestKeepingItTidy:
    def test_old_notices_are_deleted_by_the_daily_clean_up(self, company, person):
        occasion(company, [person], SCORING_FINISHED, "old")
        occasion(company, [person], PAYMENT_FAILED, "new")
        InboxItem.objects.filter(kind=SCORING_FINISHED).update(
            created_at=timezone.now() - timedelta(days=31)
        )
        assert prune_inbox() == 1
        assert list(InboxItem.objects.values_list("kind", flat=True)) == [PAYMENT_FAILED]

    def test_how_long_they_stay_comes_from_the_setting(self, company, person):
        PlatformSetting.objects.create(key="inbox.keep_days", value=5)
        clear_cache()
        occasion(company, [person])
        InboxItem.objects.update(created_at=timezone.now() - timedelta(days=6))
        assert prune_inbox() == 1

    def test_a_notice_goes_with_the_person(self, company, person):
        occasion(company, [person])
        person.delete()
        assert InboxItem.objects.count() == 0
