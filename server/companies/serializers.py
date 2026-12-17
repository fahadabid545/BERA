from rest_framework import serializers

from core.passwords import PasswordField, PasswordTextField
from core.validation import SafeTextField, StrictSerializer

from .countries import COUNTRY_CODES, OTHER_COUNTRY
from .profile_options import (
    ACCOUNT_TYPES,
    BUSINESS,
    COMPANY_SIZES,
    HEARD_FROM,
    INDUSTRIES,
    MONTHLY_CV_ESTIMATES,
)

MAX_EMAIL_LENGTH = 254
MAX_NAME_LENGTH = 200
MAX_TOKEN_LENGTH = 200


class AccountProfileSerializer(StrictSerializer):
    """What every new account says about itself, whether it signs up with a password or Google."""

    account_type = serializers.ChoiceField(choices=ACCOUNT_TYPES)
    # A personal account has no company name: it is filled in from the person's own name.
    company_name = SafeTextField(max_length=MAX_NAME_LENGTH, required=False, allow_blank=True)
    name = SafeTextField(max_length=MAX_NAME_LENGTH)
    country = serializers.ChoiceField(
        choices=[*COUNTRY_CODES, OTHER_COUNTRY], default=OTHER_COUNTRY
    )
    phone = SafeTextField(max_length=30, required=False, allow_blank=True)
    job_title = SafeTextField(max_length=100, required=False, allow_blank=True)
    website = SafeTextField(max_length=200, required=False, allow_blank=True)
    industry = serializers.ChoiceField(choices=INDUSTRIES, required=False, allow_blank=True)
    company_size = serializers.ChoiceField(choices=COMPANY_SIZES, required=False, allow_blank=True)
    monthly_cv_estimate = serializers.ChoiceField(
        choices=MONTHLY_CV_ESTIMATES, required=False, allow_blank=True
    )
    heard_from = serializers.ChoiceField(choices=HEARD_FROM, required=False, allow_blank=True)
    accept_terms = serializers.BooleanField()

    def validate(self, values):
        if values["account_type"] == BUSINESS:
            missing = {
                field: "This field is required."
                for field in ("company_name", "industry", "company_size")
                if not values.get(field)
            }
            if missing:
                raise serializers.ValidationError(missing)
        else:
            # Business-only details are not kept for a personal account.
            values["company_name"] = values["name"]
            for field in ("website", "industry", "company_size"):
                values[field] = ""
        return values

    def validate_accept_terms(self, accepted):
        if accepted is not True:
            raise serializers.ValidationError("Accept the Terms and Privacy Policy to continue.")
        return accepted


class SignUpSerializer(AccountProfileSerializer):
    email = serializers.EmailField(max_length=MAX_EMAIL_LENGTH)
    password = PasswordField()


class VerifyEmailSerializer(StrictSerializer):
    token = SafeTextField(max_length=MAX_TOKEN_LENGTH)


class ResendVerificationSerializer(StrictSerializer):
    email = serializers.EmailField(max_length=MAX_EMAIL_LENGTH)


class ForgotPasswordSerializer(StrictSerializer):
    email = serializers.EmailField(max_length=MAX_EMAIL_LENGTH)


class ResetPasswordSerializer(StrictSerializer):
    token = SafeTextField(max_length=MAX_TOKEN_LENGTH)
    password = PasswordField()
    confirm_password = PasswordTextField()

    def validate(self, values):
        if values["password"] != values["confirm_password"]:
            raise serializers.ValidationError({"confirm_password": "The passwords do not match."})
        return values
