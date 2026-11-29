import hmac

from django.conf import settings
from rest_framework.decorators import (
    api_view,
    authentication_classes,
    permission_classes,
    throttle_classes,
)
from rest_framework.response import Response

from core.errors import AppError
from core.permissions import PublicAccess
from core.throttles import LoginThrottle, limited

from . import google
from .login import refuse_if_not_allowed
from .serializers import GoogleCodeSerializer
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
    response.set_cookie(
        google.STATE_COOKIE,
        state,
        max_age=google.STATE_SECONDS,
        path="/api/auth/company/google/",
        httponly=True,
        secure=not settings.DEBUG,
        samesite="Strict",
    )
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
    saved = request.COOKIES.get(google.STATE_COOKIE, "")
    sent = serializer.validated_data["state"]
    if not saved or not hmac.compare_digest(saved.encode(), sent.encode()):
        raise AppError(
            "google_failed",
            "Signing in with Google did not work. Please try again.",
            status_code=400,
        )
    person = google.person_for(google.confirmed_email(serializer.validated_data["code"]))
    refuse_if_not_allowed(person)
    response = continue_company_login(request, person)
    response.delete_cookie(google.STATE_COOKIE, path="/api/auth/company/google/")
    return response
