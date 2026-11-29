from rest_framework import serializers

from core.errors import form_error
from core.validation import StrictSerializer

MOST_ADDED_AT_ONCE = 5000


class AddToComparisonSerializer(StrictSerializer):
    """Which candidates to put on the comparison list: the ones named, or all of them."""

    candidate_ids = serializers.ListField(
        child=serializers.UUIDField(), required=False, max_length=MOST_ADDED_AT_ONCE
    )
    all = serializers.BooleanField(required=False, default=False)

    def validate(self, attrs):
        if attrs["all"] == bool(attrs.get("candidate_ids")):
            raise form_error({"candidate_ids": "Name the candidates to add, or choose all."})
        return attrs
