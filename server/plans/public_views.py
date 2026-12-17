from rest_framework.decorators import api_view, authentication_classes, permission_classes
from rest_framework.response import Response

from companies.country_detection import detect_country
from core.permissions import PublicAccess
from platform_settings.service import get_setting

from . import trial_requests
from .pricing import charge_price, price_for
from .service import active_plans


def describe_for_visitor(plan, country):
    """Only what the pricing page shows: no status, subscriber count or waiting changes."""
    price = price_for(plan, country)
    charged = charge_price(plan)
    return {
        "id": plan.pk,
        "name": plan.name,
        "description": plan.description,
        "price": {
            "currency": price.currency,
            "amount": f"{price.amount:.2f}",
            "note": price.note,
            "approximate": price.approximate,
        },
        "charged": {"currency": charged.currency, "amount": f"{charged.amount:.2f}"},
        "cvs_per_month": plan.cvs_per_month,
        "cvs_per_project": plan.cvs_per_project,
        "max_projects": plan.max_projects,
        "max_team_accounts": plan.max_team_accounts,
        "max_top_n": plan.max_top_n,
    }


@api_view(["GET"])
@authentication_classes([])
@permission_classes([PublicAccess])  # the pricing page is shown before there is an account
def public_plans(request):
    country = detect_country(request)
    plans = active_plans().order_by("display_order", "id")[: get_setting("plans.max_active")]
    return Response([describe_for_visitor(plan, country) for plan in plans])


@api_view(["GET"])
@authentication_classes([])
@permission_classes([PublicAccess])  # the pricing page decides whether to show the trial card
def trial_offer(request):
    return Response({"enabled": trial_requests.offer_is_on()})
