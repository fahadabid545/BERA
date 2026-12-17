"""A company asks for its free trial from the pricing page; a super admin decides.

The card on the pricing page shows only while the platform setting `trials.request_card_enabled`
is on. A request never starts anything by itself. Approving starts the one trial every company
may have (see `trials.py`, which also refuses a second one); declining only closes the request.
"""

from django.db import IntegrityError, transaction
from django.utils import timezone

from audit.service import record
from core.errors import AppError
from platform_settings.service import get_setting

from . import subscriptions, trials
from .models import TrialRequest

Status = TrialRequest.Status
APPROVED_REASON = "Approved a free trial request."


def offer_is_on():
    return get_setting("trials.request_card_enabled")


def request_trial(company, owner):
    """Records the company's request. Asking again while one waits changes nothing."""
    if not offer_is_on():
        raise AppError(
            "trial_requests_off", "Free trials are not offered right now.", status_code=404
        )
    subscription = subscriptions.get_subscription(company.pk)
    if subscription.trial_started_at is not None or (
        subscriptions.effective_state(subscription) not in subscriptions.CAN_BE_GRANTED_FREE
    ):
        raise AppError("trial_used", subscriptions.TRIAL_NOT_AVAILABLE, status_code=409)
    waiting = TrialRequest.objects.filter(company=company, status=Status.PENDING).first()
    if waiting is not None:
        return waiting
    try:
        with transaction.atomic():
            row = TrialRequest.objects.create(company=company)
            record("trial.requested", actor=owner, company_id=company.pk)
    except IntegrityError:
        # A double click made two requests at once; the first one stands.
        return TrialRequest.objects.get(company=company, status=Status.PENDING)
    return row


def own_request(company_id):
    """The company's latest request, or None."""
    return TrialRequest.objects.filter(company_id=company_id).first()


def _waiting(request_id):
    row = (
        TrialRequest.objects.select_for_update()
        .select_related("company")
        .filter(pk=request_id)
        .first()
    )
    if row is None:
        raise AppError("trial_request_not_found", "There is no such request.", status_code=404)
    if row.status != Status.PENDING:
        raise AppError(
            "trial_request_decided", "This request was already decided.", status_code=409
        )
    return row


def approve(admin, request_id, *, plan, days, cv_limit):
    with transaction.atomic():
        row = _waiting(request_id)
        trials.start_for_company(
            row.company_id, plan, days=days, cv_limit=cv_limit, by=admin, reason=APPROVED_REASON
        )
        _close(row, Status.APPROVED, admin, "admin.trial_request_approved")
    return row


def decline(admin, request_id):
    with transaction.atomic():
        row = _waiting(request_id)
        _close(row, Status.DECLINED, admin, "admin.trial_request_declined")
    return row


def _close(row, status, admin, kind):
    row.status = status
    row.decided_at = timezone.now()
    row.save(update_fields=["status", "decided_at"])
    record(kind, actor=admin, company_id=row.company_id, details={"request_id": str(row.pk)})


def describe(row):
    owner = row.company.users.filter(role="owner").first()
    return {
        "id": str(row.pk),
        "status": row.status,
        "company_id": str(row.company_id),
        "company_name": row.company.name,
        "account_type": row.company.account_type,
        "country": row.company.country,
        "owner_name": owner.name if owner else "",
        "created_at": row.created_at.isoformat(),
    }


def list_requests(status=None):
    rows = TrialRequest.objects.select_related("company")
    if status:
        rows = rows.filter(status=status)
    return [describe(row) for row in rows]
