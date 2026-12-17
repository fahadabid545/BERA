from rest_framework import serializers

from companies.serializers import AccountProfileSerializer
from core.passwords import PasswordTextField
from core.validation import StrictSerializer

MAX_EMAIL_LENGTH = 254
# A password is checked, not stored, so it only needs to be text; whether it is too long to be
# real is decided in login.py (where it counts as a wrong guess).
MAX_PASSWORD_LENGTH = 4096


class LoginSerializer(StrictSerializer):
    email = serializers.CharField(max_length=MAX_EMAIL_LENGTH)
    password = serializers.CharField(
        max_length=MAX_PASSWORD_LENGTH, trim_whitespace=False, write_only=True
    )

    def to_internal_value(self, data):
        # CharField would quietly turn numbers into text; input must have the right type.
        for name in ("email", "password"):
            if isinstance(data, dict) and name in data and not isinstance(data[name], str):
                raise serializers.ValidationError({name: ["Enter text."]})
        return super().to_internal_value(data)


class PasswordCheckSerializer(StrictSerializer):
    password = PasswordTextField()


class ChangePasswordSerializer(StrictSerializer):
    # The rules for the new password are applied after the current one is checked.
    current_password = PasswordTextField()
    password = PasswordTextField()
    confirm_password = PasswordTextField()


class GoogleCodeSerializer(StrictSerializer):
    """What Google's redirect brings back: its one-time code and the state this browser sent."""

    code = serializers.CharField(max_length=2048, trim_whitespace=False)
    state = serializers.CharField(max_length=256, trim_whitespace=False)

    def to_internal_value(self, data):
        for name in ("code", "state"):
            if isinstance(data, dict) and name in data and not isinstance(data[name], str):
                raise serializers.ValidationError({name: ["Enter text."]})
        return super().to_internal_value(data)


class GoogleSignUpSerializer(AccountProfileSerializer):
    """A new Google user's choices: the ticket proves the address, nothing else is trusted."""

    ticket = serializers.CharField(max_length=2048, trim_whitespace=False)
