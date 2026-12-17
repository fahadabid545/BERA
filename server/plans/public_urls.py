from django.urls import path

from . import public_views

urlpatterns = [
    path("", public_views.public_plans),
    path("trial-offer/", public_views.trial_offer),
]
