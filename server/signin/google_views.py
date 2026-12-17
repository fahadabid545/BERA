import hmac

from rest_framework.decorators import (
    api_view,
    authentication_classes,
    permission_classes,
    throttle_classes,
)
from rest_framework.response import Response

from companies.signup import sign_up_with_google
from core.errors import AppError
from core.permissions import PublicAccess
from core.throttles import LoginThrottle, limited

from . import google
from .cookies import GOOGLE_STATE_COOKIE, clear_google_state_cookie, set_google_state_cookie
from .login import refuse_if_not_allowed
from .serializers import GoogleCodeSerializer, GoogleSignUpSerializer
from .views import continue_company_login


def _off():
    return AppError("google_off", "Signing in with Google is not available.", status_code=404)


@api_view(["GET"])
@authentication_classes([])
@permission_classes([PublicAccess])  # the login page asks before anyone is signed in
@throttle_classes(limited())
def google_status(request):
    return Response({"enabled": google.enabled()})


@api_view(["POST"])
@authentication_classes([])
@permission_classes([PublicAccess])  # starts a sign-in, so nobody is signed in yet
@throttle_classes(limited(LoginThrottle))
def google_start(request):
    if not google.enabled():
        raise _off()
    state = google.new_state()
    response = Response({"url": google.authorization_url(state)})
    # Only this browser can finish the sign-in it started: the state comes back with the code.
    set_google_state_cookie(response, state, seconds=google.STATE_SECONDS)
    return response


@api_view(["POST"])
@authentication_classes([])
@permission_classes([PublicAccess])  # Google's confirmed address is the credential
@throttle_classes(limited(LoginThrottle))
def google_login(request):
    if not google.enabled():
        raise _off()
    serializer = GoogleCodeSerializer(data=request.data)
    serializer.is_valid(raise_exception=True)
    saved = request.COOKIES.get(GOOGLE_STATE_COOKIE, "")
    sent = serializer.validated_data["state"]
    if not saved or not hmac.compare_digest(saved.encode(), sent.encode()):
        raise AppError(
            "google_failed",
            "Signing in with Google did not work. Please try again.",
            status_code=400,
        )
    email = google.confirmed_email(serializer.validated_data["code"])
    person = google.person_for(email)
    if person is None:
        # Google vouches for the address; the person still has to say what account they want.
        response = Response({"status": "signup_needed", "ticket": google.make_signup_ticket(email)})
    else:
        refuse_if_not_allowed(person)
        response = continue_company_login(request, person)
    clear_google_state_cookie(response)
    return response


@api_view(["POST"])
@authentication_classes([])
@permission_classes(
    [PublicAccess]
)  # the signed ticket from Google's confirmation is the credential
@throttle_classes(limited(LoginThrottle))
def google_signup(request):
    if not google.enabled():
        raise _off()
    serializer = GoogleSignUpSerializer(data=request.data)
    serializer.is_valid(raise_exception=True)
    values = serializer.validated_data
    values.pop("accept_terms")
    email = google.email_from_signup_ticket(values.pop("ticket"))
    if google.person_for(email) is not None:
        raise AppError(
            "google_failed",
            "Signing in with Google did not work. Please try again.",
            status_code=400,
        )
    person = sign_up_with_google(email=email, **values)
    return continue_company_login(request, person)
