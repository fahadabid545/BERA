"""The emails a person can get besides the account ones (sign-in, password, invites).

An optional kind can be switched off by each person for themselves. A required one is billing
or security: it is always sent, and the choices screen shows it without a switch.
"""

from dataclasses import dataclass


@dataclass(frozen=True)
class Kind:
    name: str
    label: str
    required: bool


BATCH_FINISHED = "batch_finished"
PROJECT_CLOSING = "project_closing"
SCORING_FINISHED = "scoring_finished"
GRADE_A_ARRIVED = "grade_a_arrived"
USAGE_WARNING = "usage_warning"
USAGE_LIMIT_REACHED = "usage_limit_reached"
SUBSCRIPTION_ENDING = "subscription_ending"
SUBSCRIPTION_RENEWING = "subscription_renewing"
TRIAL_ENDING = "trial_ending"
PAYMENT_FAILED = "payment_failed"

KINDS = (
    Kind(BATCH_FINISHED, "Finished uploads", required=False),
    Kind(PROJECT_CLOSING, "Project closing soon", required=False),
    Kind(SCORING_FINISHED, "Project scoring finished", required=False),
    Kind(GRADE_A_ARRIVED, "Grade A candidate arrived", required=False),
    Kind(USAGE_WARNING, "Usage warnings", required=False),
    Kind(USAGE_LIMIT_REACHED, "Usage limit reached", required=False),
    Kind(SUBSCRIPTION_ENDING, "Subscription ending", required=True),
    Kind(SUBSCRIPTION_RENEWING, "Subscription renewing", required=True),
    Kind(TRIAL_ENDING, "Free trial ending", required=True),
    Kind(PAYMENT_FAILED, "Payment failed", required=True),
)
BY_NAME = {kind.name: kind for kind in KINDS}
