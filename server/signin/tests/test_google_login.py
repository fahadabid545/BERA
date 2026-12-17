import httpx
import pytest
from django.test import override_settings
from rest_framework.test import APIClient

from companies.models import Company, CompanyUser
from core.tests.factories import make_company, make_company_user
from signin import google
from signin.cookies import GOOGLE_STATE_COOKIE, access_cookie_name
from signin.models import Session

START = "/api/auth/company/google/start/"
FINISH = "/api/auth/company/google/"
STATUS = "/api/auth/company/google/status/"
KEYS = {"GOOGLE_CLIENT_ID": "fake-client-id", "GOOGLE_CLIENT_SECRET": "fake-client-secret"}

pytestmark = pytest.mark.django_db


@pytest.fixture(autouse=True)
def configured():
    with override_settings(**KEYS):
        yield


@pytest.fixture
def google_says(monkeypatch):
    """Fakes Google: the token exchange succeeds and the profile holds `profile`."""
    answers = {
        "profile": {"email": "owner@example.test", "email_verified": True},
        "token_status": 200,
        "profile_status": 200,
        "calls": [],
    }

    def post(url, **kwargs):
        answers["calls"].append(("post", url, kwargs))
        return httpx.Response(answers["token_status"], json={"access_token": "fake-access-token"})

    def get(url, **kwargs):
        answers["calls"].append(("get", url, kwargs))
        return httpx.Response(answers["profile_status"], json=answers["profile"])

    monkeypatch.setattr(google.httpx, "post", post)
    monkeypatch.setattr(google.httpx, "get", get)
    return answers


def owner(email="owner@example.test", **fields):
    fields = {"email_verified": True, "role": "owner", **fields}
    company = fields.pop("company", None) or make_company()
    return make_company_user(company, email=email, **fields)


def started(client=None):
    client = client or APIClient()
    response = client.post(START, {}, format="json")
    return client, response


def finish(client, state=None, code="fake-code"):
    state = client.cookies[GOOGLE_STATE_COOKIE].value if state is None else state
    return client.post(FINISH, {"code": code, "state": state}, format="json")


def error_code(response):
    return response.json()["error"]["code"]


class TestStarting:
    def test_the_login_page_can_ask_whether_it_is_on(self):
        assert APIClient().get(STATUS).json() == {"enabled": True}
        with override_settings(GOOGLE_CLIENT_ID="", GOOGLE_CLIENT_SECRET=""):
            assert APIClient().get(STATUS).json() == {"enabled": False}

    def test_it_sends_the_person_to_google_with_a_state_kept_in_a_protected_cookie(self):
        client, response = started()
        assert response.status_code == 200
        url = response.json()["url"]
        state = client.cookies[GOOGLE_STATE_COOKIE].value
        assert url.startswith(google.AUTHORIZE_URL) and f"state={state}" in url
        assert "client_id=fake-client-id" in url and "fake-client-secret" not in url
        cookie = response.cookies[GOOGLE_STATE_COOKIE]
        assert cookie["httponly"] and cookie["samesite"] == "Strict"

    def test_every_start_has_its_own_state(self):
        states = {started()[0].cookies[GOOGLE_STATE_COOKIE].value for _ in range(3)}
        assert len(states) == 3

    def test_without_keys_it_is_off(self):
        with override_settings(GOOGLE_CLIENT_ID="", GOOGLE_CLIENT_SECRET=""):
            response = APIClient().post(START, {}, format="json")
            assert response.status_code == 404 and error_code(response) == "google_off"
            assert (
                APIClient().post(FINISH, {"code": "c", "state": "s"}, format="json").status_code
                == 404
            )

    def test_a_secret_alone_does_not_turn_it_on(self):
        with override_settings(GOOGLE_CLIENT_ID=""):
            assert APIClient().get(STATUS).json() == {"enabled": False}


class TestSigningIn:
    def test_a_person_whose_address_google_confirms_is_signed_in(self, google_says):
        account = owner()
        client, _ = started()
        response = finish(client)
        assert response.status_code == 200 and response.json() == {"status": "ok"}
        assert Session.objects.get().user_id == account.pk
        assert access_cookie_name("company") in response.cookies
        assert response.cookies[GOOGLE_STATE_COOKIE].value == ""

    def test_the_code_goes_to_google_with_the_secret_only_on_the_server(self, google_says):
        owner()
        client, _ = started()
        response = finish(client, code="one-time-code")
        method, url, kwargs = google_says["calls"][0]
        assert url == google.TOKEN_URL and kwargs["data"]["code"] == "one-time-code"
        assert "fake-client-secret" not in response.content.decode()

    def test_the_address_is_matched_ignoring_case(self, google_says):
        owner()
        google_says["profile"] = {"email": "Owner@Example.TEST", "email_verified": True}
        client, _ = started()
        assert finish(client).status_code == 200

    def test_a_new_address_gets_a_ticket_and_no_account_yet(self, google_says):
        google_says["profile"] = {"email": "nobody@example.test", "email_verified": True}
        before = CompanyUser.objects.count()
        client, _ = started()
        response = finish(client)
        body = response.json()
        assert response.status_code == 200 and body["status"] == "signup_needed"
        assert google.email_from_signup_ticket(body["ticket"]) == "nobody@example.test"
        assert CompanyUser.objects.count() == before and Session.objects.count() == 0

    def test_an_address_google_has_not_confirmed_is_refused(self, google_says):
        owner()
        google_says["profile"] = {"email": "owner@example.test", "email_verified": False}
        client, _ = started()
        assert error_code(finish(client)) == "google_failed"
        assert Session.objects.count() == 0

    def test_a_profile_without_an_address_is_refused(self, google_says):
        google_says["profile"] = {"email_verified": True}
        client, _ = started()
        assert error_code(finish(client)) == "google_failed"

    def test_google_refusing_the_code_is_refused(self, google_says):
        owner()
        google_says["token_status"] = 400
        client, _ = started()
        assert error_code(finish(client)) == "google_failed"

    def test_google_failing_on_the_profile_is_refused(self, google_says):
        owner()
        google_says["profile_status"] = 500
        client, _ = started()
        assert error_code(finish(client)) == "google_failed"

    def test_google_not_answering_is_an_error_in_words_not_a_crash(self, google_says, monkeypatch):
        owner()

        def down(*args, **kwargs):
            raise httpx.ConnectTimeout("slow")

        monkeypatch.setattr(google.httpx, "post", down)
        client, _ = started()
        response = finish(client)
        assert response.status_code == 400 and error_code(response) == "google_failed"
        assert "slow" not in response.content.decode()


class TestTheState:
    def test_a_wrong_state_is_refused_and_nobody_is_signed_in(self, google_says):
        owner()
        client, _ = started()
        response = finish(client, state="not-the-state")
        assert error_code(response) == "google_failed" and Session.objects.count() == 0
        assert not any(call[0] == "post" for call in google_says["calls"])

    def test_a_browser_that_never_started_is_refused(self, google_says):
        owner()
        response = APIClient().post(FINISH, {"code": "c", "state": "s"}, format="json")
        assert error_code(response) == "google_failed" and Session.objects.count() == 0

    def test_the_state_is_used_once(self, google_says):
        owner()
        client, _ = started()
        state = client.cookies[GOOGLE_STATE_COOKIE].value
        assert finish(client, state=state).status_code == 200
        assert error_code(finish(client, state=state)) == "google_failed"

    def test_missing_or_wrongly_typed_fields_are_refused(self):
        client, _ = started()
        for body in ({}, {"code": "c"}, {"code": 1, "state": "s"}, {"code": "c", "state": ["s"]}):
            assert client.post(FINISH, body, format="json").status_code == 400


class TestTheSameChecksAsAPassword:
    def test_a_blocked_person_is_refused(self, google_says):
        owner(status=CompanyUser.Status.BLOCKED)
        client, _ = started()
        response = finish(client)
        assert response.status_code == 403 and error_code(response) == "access_blocked"
        assert Session.objects.count() == 0

    def test_a_suspended_company_is_refused(self, google_says):
        account = owner()
        Company.objects.filter(pk=account.company_id).update(status=Company.Status.SUSPENDED)
        client, _ = started()
        assert error_code(finish(client)) == "company_suspended"

    def test_an_unverified_email_on_our_side_is_refused(self, google_says):
        owner(email_verified=False)
        client, _ = started()
        assert error_code(finish(client)) == "email_not_verified"

    def test_two_step_is_still_asked_for(self, google_says):
        owner(two_step_enabled=True)
        client, _ = started()
        response = finish(client)
        assert response.json()["status"] == "two_step_required"
        assert Session.objects.count() == 0


SIGNUP = "/api/auth/company/google/signup/"


def signup_body(ticket, **changes):
    body = {
        "ticket": ticket,
        "account_type": "business",
        "company_name": "Fake Google Ltd",
        "industry": "technology",
        "company_size": "11-50",
        "name": "Fake Person",
        "country": "DE",
        "accept_terms": True,
    }
    return {**body, **changes}


NEW_EMAIL = "new.person@example.test"


def ticket_for(email=NEW_EMAIL):
    return google.make_signup_ticket(email)


class TestSigningUpWithGoogle:
    def test_it_creates_a_verified_account_and_signs_in(self):
        response = APIClient().post(SIGNUP, signup_body(ticket_for()), format="json")
        assert response.status_code == 200 and response.json() == {"status": "ok"}
        person = CompanyUser.objects.get(email="new.person@example.test")
        assert person.email_verified and person.role == "owner"
        assert not person.check_password("anything")
        assert (person.company.account_type, person.company.name) == ("business", "Fake Google Ltd")
        assert Session.objects.get().user_id == person.pk

    def test_a_personal_account_takes_the_persons_name(self):
        body = signup_body(ticket_for(), account_type="personal", company_name="")
        assert APIClient().post(SIGNUP, body, format="json").status_code == 200
        company = Company.objects.get(users__email=NEW_EMAIL)
        assert (company.account_type, company.name) == ("personal", "Fake Person")

    def test_a_business_needs_its_details(self):
        body = signup_body(ticket_for(), industry="")
        response = APIClient().post(SIGNUP, body, format="json")
        assert response.status_code == 400 and "industry" in response.json()["error"]["fields"]
        assert not CompanyUser.objects.filter(email=NEW_EMAIL).exists()

    def test_terms_must_be_accepted(self):
        body = signup_body(ticket_for(), accept_terms=False)
        assert APIClient().post(SIGNUP, body, format="json").status_code == 400

    def test_a_forged_ticket_is_refused(self):
        response = APIClient().post(SIGNUP, signup_body("forged"), format="json")
        assert error_code(response) == "google_signup_expired"
        assert not CompanyUser.objects.filter(email=NEW_EMAIL).exists()

    def test_an_old_ticket_is_refused(self):
        ticket = ticket_for()
        with override_settings(), pytest.MonkeyPatch.context() as patch:
            patch.setattr(google.signing, "loads", _expired)
            response = APIClient().post(SIGNUP, signup_body(ticket), format="json")
        assert error_code(response) == "google_signup_expired"

    def test_an_address_that_got_an_account_meanwhile_is_refused(self):
        owner(email="new.person@example.test")
        response = APIClient().post(SIGNUP, signup_body(ticket_for()), format="json")
        assert error_code(response) == "google_failed"
        assert CompanyUser.objects.filter(email=NEW_EMAIL).count() == 1

    def test_the_email_cannot_be_chosen_in_the_body(self):
        body = signup_body(ticket_for(), email="other@example.test")
        assert APIClient().post(SIGNUP, body, format="json").status_code == 400

    def test_it_is_off_without_the_keys(self):
        with override_settings(GOOGLE_CLIENT_ID=""):
            response = APIClient().post(SIGNUP, signup_body(ticket_for()), format="json")
        assert response.status_code == 404


def _expired(*args, **kwargs):
    raise google.signing.SignatureExpired("too old")
