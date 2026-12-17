from django.urls import path

from . import trial_views

urlpatterns = [
    path("requests/", trial_views.TrialRequestList.as_view()),
    path("requests/<uuid:id>/approve/", trial_views.ApproveTrialRequest.as_view()),
    path("requests/<uuid:id>/decline/", trial_views.DeclineTrialRequest.as_view()),
    path("codes/", trial_views.TrialCodeList.as_view()),
    path("codes/<int:id>/", trial_views.TrialCodeDetail.as_view()),
]
