"""Signing in with Google (the authorization-code flow, all on the server).

Google only vouches for an email address. An address that already belongs to a Bera person goes
through the same checks (blocked, suspended company, two-step) as with a password. A new address
gets a short-lived signed ticket instead, and the person then says what kind of account they
want before it is created (see `google_signup`). The feature is off until `GOOGLE_CLIENT_ID` and
`GOOGLE_CLIENT_SECRET` are set.
"""

import secrets
from urllib.parse import urlencode

import httpx
from django.conf import settings
from django.core import signing

from companies.models import CompanyUser
from core.errors import AppError
from core.field_protection import normalize_email
from platform_settings.service import get_setting

AUTHORIZE_URL = "https://accounts.google.com/o/oauth2/v2/auth"
TOKEN_URL = "https://oauth2.googleapis.com/token"
USERINFO_URL = "https://openidconnect.googleapis.com/v1/userinfo"
STATE_SECONDS = 600
TICKET_SALT = "google-signup"


def enabled():
    return bool(settings.GOOGLE_CLIENT_ID and settings.GOOGLE_CLIENT_SECRET)


def redirect_address():
    return f"{settings.WEB_BASE_URL}/login/google"


def new_state():
    return secrets.token_urlsafe(32)


def authorization_url(state):
    query = urlencode(
        {
            "client_id": settings.GOOGLE_CLIENT_ID,
            "redirect_uri": redirect_address(),
            "response_type": "code",
            "scope": "openid email",
            "state": state,
            "prompt": "select_account",
        }
    )
    return f"{AUTHORIZE_URL}?{query}"


def _failed():
    return AppError(
        "google_failed", "Signing in with Google did not work. Please try again.", status_code=400
    )


def confirmed_email(code):
    """The email address Google confirms for this one-time code; an error when it cannot."""
    timeout = get_setting("signin.google_timeout_seconds")
    try:
        token = httpx.post(
            TOKEN_URL,
            data={
                "code": code,
                "client_id": settings.GOOGLE_CLIENT_ID,
                "client_secret": settings.GOOGLE_CLIENT_SECRET,
                "redirect_uri": redirect_address(),
                "grant_type": "authorization_code",
            },
            timeout=timeout,
        )
        if token.status_code != 200:
            raise _failed()
        info = httpx.get(
            USERINFO_URL,
            headers={"Authorization": f"Bearer {token.json()['access_token']}"},
            timeout=timeout,
        )
        if info.status_code != 200:
            raise _failed()
        body = info.json()
    except (httpx.HTTPError, KeyError, ValueError) as error:
        raise _failed() from error
    if not body.get("email") or body.get("email_verified") is not True:
        raise _failed()
    return normalize_email(body["email"])


def person_for(email):
    """The existing person with this address, or None when Google is vouching for a new one."""
    return CompanyUser.objects.filter(email=email).select_related("company").first()


def make_signup_ticket(email):
    return signing.dumps({"email": email}, salt=TICKET_SALT)


def email_from_signup_ticket(ticket):
    """The address a ticket vouches for; an error when it is forged, altered or too old."""
    try:
        age = get_setting("signin.google_signup_ticket_seconds")
        return signing.loads(ticket, salt=TICKET_SALT, max_age=age)["email"]
    except (signing.BadSignature, KeyError) as error:
        raise AppError(
            "google_signup_expired",
            "This sign-up took too long. Please start again with Google.",
            status_code=400,
        ) from error
