import pytest
from rest_framework.test import APIClient

from adminusers.tests.test_admin_roles import client_for
from audit.models import AuditEvent
from core.tests.factories import make_admin_user, make_company
from cvs.tests.test_ai_reading import set_setting
from cvs.tests.test_processing import make_plan
from plans import subscriptions as subs
from plans.models import Subscription, TrialRequest
from plans.tests.test_trials import signed_in

pytestmark = pytest.mark.django_db
OFFER = "/api/plans/trial-offer/"
ASK = "/api/company/billing/trial/request/"
LIST = "/api/admin/trials/requests/"
State = Subscription.State


@pytest.fixture
def plan():
    return make_plan(cvs_per_month=100)


@pytest.fixture
def card_on():
    set_setting("trials.request_card_enabled", True)


@pytest.fixture
def company():
    return make_company()


@pytest.fixture
def boss():
    return client_for(make_admin_user(role="super"))


def approve_body(plan, **changes):
    return {"plan_id": plan.pk, "days": 14, "cv_limit": 50, **changes}


def ask(company, client=None):
    client = client or signed_in(company)[0]
    return client.post(ASK, {}, format="json")


def waiting_id(boss):
    return boss.get(LIST).json()["requests"][0]["id"]


class TestTheCardSwitch:
    def test_the_card_is_off_until_the_admin_switches_it_on(self):
        assert APIClient().get(OFFER).json() == {"enabled": False}

    def test_the_card_is_on_after_the_switch(self, card_on):
        assert APIClient().get(OFFER).json() == {"enabled": True}

    def test_it_needs_no_sign_in(self):
        assert APIClient().get(OFFER).status_code == 200

    def test_asking_while_the_card_is_off_is_refused(self, company):
        response = ask(company)
        assert response.status_code == 404
        assert response.json()["error"]["code"] == "trial_requests_off"
        assert not TrialRequest.objects.exists()


class TestAsking:
    def test_the_owner_makes_a_pending_request(self, card_on, company):
        response = ask(company)
        assert response.status_code == 201 and response.json() == {"status": "pending"}
        assert TrialRequest.objects.get().company_id == company.pk
        assert AuditEvent.objects.filter(kind="trial.requested").count() == 1

    def test_asking_twice_keeps_one_request(self, card_on, company):
        client, _ = signed_in(company)
        client.post(ASK, {}, format="json")
        assert client.post(ASK, {}, format="json").status_code == 201
        assert TrialRequest.objects.count() == 1

    def test_the_owner_sees_the_state_of_the_request(self, card_on, company):
        client, _ = signed_in(company)
        assert client.get(ASK).json() == {"status": None}
        client.post(ASK, {}, format="json")
        assert client.get(ASK).json() == {"status": "pending"}

    def test_a_member_cannot_ask(self, card_on, company):
        client, _ = signed_in(company, role="member")
        assert client.post(ASK, {}, format="json").status_code == 403

    def test_a_visitor_cannot_ask(self, card_on):
        assert APIClient().post(ASK, {}, format="json").status_code in (401, 403)

    def test_a_company_that_had_its_trial_cannot_ask_again(self, card_on, company, plan):
        Subscription.objects.update_or_create(
            company=company, defaults={"trial_started_at": subs.timezone.now()}
        )
        response = ask(company)
        assert response.status_code == 409 and response.json()["error"]["code"] == "trial_used"

    def test_a_paying_company_cannot_ask(self, card_on, company, plan):
        Subscription.objects.update_or_create(
            company=company,
            defaults={
                "state": State.ACTIVE,
                "plan": plan,
                "period_end": subs.timezone.now() + subs.timedelta(days=10),
            },
        )
        assert ask(company).status_code == 409


class TestDeciding:
    def test_the_admin_sees_the_waiting_request(self, card_on, company, boss):
        ask(company)
        row = boss.get(LIST).json()["requests"][0]
        assert (row["company_name"], row["status"], row["account_type"]) == (
            company.name,
            "pending",
            "business",
        )

    def test_approving_starts_the_trial_and_closes_the_request(
        self,
        card_on,
        company,
        boss,
        plan,
    ):
        ask(company)
        request_id = waiting_id(boss)
        response = boss.post(f"{LIST}{request_id}/approve/", approve_body(plan), format="json")
        assert response.status_code == 200 and response.json()["status"] == "approved"
        subscription = subs.get_subscription(company.pk)
        assert subscription.state == State.GRANTED_FREE and subscription.trial_cv_limit == 50
        assert TrialRequest.objects.get().decided_at is not None
        kinds = set(AuditEvent.objects.values_list("kind", flat=True))
        assert {"admin.trial_request_approved", "admin.trial_started"} <= kinds

    def test_the_limits_are_checked(self, card_on, company, boss, plan):
        ask(company)
        response = boss.post(
            f"{LIST}{waiting_id(boss)}/approve/", approve_body(plan, days=0), format="json"
        )
        assert response.status_code == 400
        assert TrialRequest.objects.get().status == "pending"

    def test_declining_closes_it_without_a_trial(self, card_on, company, boss):
        ask(company)
        response = boss.post(f"{LIST}{waiting_id(boss)}/decline/", {}, format="json")
        assert response.json()["status"] == "declined"
        assert subs.get_subscription(company.pk).state == State.NO_PLAN
        assert AuditEvent.objects.filter(kind="admin.trial_request_declined").count() == 1

    def test_a_decided_request_cannot_be_decided_again(self, card_on, company, boss):
        ask(company)
        request_id = waiting_id(boss)
        boss.post(f"{LIST}{request_id}/decline/", {}, format="json")
        again = boss.post(f"{LIST}{request_id}/decline/", {}, format="json")
        assert again.status_code == 409
        assert again.json()["error"]["code"] == "trial_request_decided"

    def test_a_declined_company_can_ask_again(self, card_on, company, boss):
        client, _ = signed_in(company)
        ask(company, client)
        boss.post(f"{LIST}{waiting_id(boss)}/decline/", {}, format="json")
        assert ask(company, client).status_code == 201
        assert TrialRequest.objects.filter(status="pending").count() == 1

    def test_the_list_can_be_filtered_by_status(self, card_on, company, boss):
        ask(company)
        assert len(boss.get(LIST + "?status=approved").json()["requests"]) == 0
        assert len(boss.get(LIST + "?status=pending").json()["requests"]) == 1

    def test_an_unknown_request_is_not_found(self, boss, plan):
        missing = "00000000-0000-0000-0000-000000000000"
        response = boss.post(f"{LIST}{missing}/approve/", approve_body(plan), format="json")
        assert response.status_code == 404

    def test_a_support_admin_cannot_list_or_decide(self, card_on, company, plan):
        support = client_for(make_admin_user(role="support"))
        ask(company)
        assert support.get(LIST).status_code == 403
        some = TrialRequest.objects.get()
        body = approve_body(plan)
        assert support.post(f"{LIST}{some.pk}/approve/", body, format="json").status_code == 403
        assert support.post(f"{LIST}{some.pk}/decline/", {}, format="json").status_code == 403

    def test_a_company_cannot_use_the_admin_routes(self, card_on, company):
        client, _ = signed_in(company)
        assert client.get(LIST).status_code in (401, 403)


class TestAnotherCompany:
    def test_a_company_never_sees_another_companys_request(self, card_on, company):
        ask(company)
        other = make_company()
        client, _ = signed_in(other)
        assert client.get(ASK).json() == {"status": None}

    def test_asking_for_one_company_leaves_the_other_alone(self, card_on, company):
        other = make_company()
        ask(company)
        ask(other)
        assert TrialRequest.objects.filter(company=company).count() == 1
        assert TrialRequest.objects.filter(company=other).count() == 1
