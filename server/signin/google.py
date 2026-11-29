"""Signing in with Google (the authorization-code flow, all on the server).

Google only vouches for an email address. It never creates an account: the address must already
belong to a Bera person, who then goes through the same checks (blocked, suspended company,
two-step) as with a password. The feature is off until `GOOGLE_CLIENT_ID` and
`GOOGLE_CLIENT_SECRET` are set.
"""

import secrets
from urllib.parse import urlencode

import httpx
from django.conf import settings

from companies.models import CompanyUser
from core.errors import AppError
from core.field_protection import normalize_email
from platform_settings.service import get_setting

AUTHORIZE_URL = "https://accounts.google.com/o/oauth2/v2/auth"
TOKEN_URL = "https://oauth2.googleapis.com/token"
USERINFO_URL = "https://openidconnect.googleapis.com/v1/userinfo"
STATE_COOKIE = "bera_google_state"
STATE_SECONDS = 600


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
    person = CompanyUser.objects.filter(email=email).select_related("company").first()
    if person is None:
        raise AppError(
            "google_no_account",
            f"There is no {get_setting('general.app_name')} account for this Google address. "
            "Sign up with your email first.",
            status_code=400,
        )
    return person
