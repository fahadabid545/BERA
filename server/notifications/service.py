"""Sending an email at most once per occasion, to the people who want it."""

from datetime import timedelta

from django.db import transaction
from django.utils import timezone

from core.errors import AppError
from emailing.service import send_email
from platform_settings.service import get_setting

from .kinds import BY_NAME, KINDS
from .models import InboxItem, NotificationChoice, NotificationSent


def wants(user, kind_name):
    """A required kind is always wanted; an optional one unless the person switched it off."""
    if BY_NAME[kind_name].required:
        return True
    choice = NotificationChoice.objects.filter(user=user, kind=kind_name).first()
    return choice is None or choice.enabled


def mark_handled(company_id, kind_name, key):
    """Records an occasion as dealt with, without sending anything (a lower usage level that a
    higher one makes pointless)."""
    NotificationSent.objects.get_or_create(company_id=company_id, kind=kind_name, key=key)


def notify(company_id, kind_name, key, recipients, template, **values):
    """Sends `template` to each recipient who wants it, once for this occasion. The record and
    the emails stand or fall together: a failed send leaves no record, so the next run tries
    again. Returns how many emails were sent."""
    with transaction.atomic():
        _, first_time = NotificationSent.objects.get_or_create(
            company_id=company_id, kind=kind_name, key=key
        )
        if not first_time:
            return 0
        sent = 0
        for person in recipients:
            if wants(person, kind_name):
                send_email(template, person.email, name=person.name, **values)
                InboxItem.objects.create(company_id=company_id, user=person, kind=kind_name)
                sent += 1
        return sent


def choices_of(user):
    return [
        {
            "kind": kind.name,
            "label": kind.label,
            "required": kind.required,
            "enabled": wants(user, kind.name),
        }
        for kind in KINDS
    ]


def set_choice(user, kind_name, enabled):
    kind = BY_NAME.get(kind_name)
    if kind is None:
        raise AppError("unknown_notification", "This notification does not exist.", status_code=404)
    if kind.required:
        raise AppError(
            "notification_required",
            "This email cannot be switched off.",
            status_code=409,
        )
    NotificationChoice.objects.update_or_create(
        company_id=user.company_id, user=user, kind=kind_name, defaults={"enabled": enabled}
    )
    return choices_of(user)


def inbox_of(user):
    """The person's latest notices, newest first, and how many are unread."""
    own = InboxItem.objects.filter(user=user)
    return {
        "refresh_seconds": get_setting("live_updates.max_delay_seconds"),
        "unread": own.filter(read_at__isnull=True).count(),
        "items": [
            {
                "id": str(item.pk),
                "kind": item.kind,
                "label": BY_NAME[item.kind].label,
                "created_at": item.created_at.isoformat(),
                "read": item.read_at is not None,
            }
            for item in own.order_by("-created_at", "-pk")[: get_setting("inbox.page_size")]
            if item.kind in BY_NAME
        ],
    }


def mark_inbox_read(user):
    InboxItem.objects.filter(user=user, read_at__isnull=True).update(read_at=timezone.now())


def prune_inbox():
    """Deletes notices older than `inbox.keep_days`; run by the daily job."""
    cutoff = timezone.now() - timedelta(days=get_setting("inbox.keep_days"))
    return InboxItem.objects.filter(created_at__lt=cutoff).delete()[0]
