from django.urls import path

from freeaccess import views as free_access_views

from . import card_views, checkout_views, discount_views, invoice_views, renewal_views, trial_views

urlpatterns = [
    path("code/", discount_views.CheckCode.as_view()),
    path("trial/request/", trial_views.RequestTrial.as_view()),
    path("trial/redeem/", trial_views.RedeemTrialCode.as_view()),
    path("beta/redeem/", free_access_views.RedeemBetaCode.as_view()),
    path("checkout/", checkout_views.CheckoutView.as_view()),
    path("checkout/confirm/", checkout_views.CheckoutConfirmView.as_view()),
    path("change-plan/", checkout_views.ChangePlanView.as_view()),
    path("change-plan/cancel/", checkout_views.CancelDowngradeView.as_view()),
    path("cancel/", renewal_views.CancelRenewalView.as_view()),
    path("resume/", renewal_views.ResumeRenewalView.as_view()),
    path("portal/", renewal_views.BillingPortalView.as_view()),
    path("card/", card_views.CardView.as_view()),
    path("card/update/", card_views.CardUpdateView.as_view()),
    path("card/check/", card_views.CardCheckView.as_view()),
    path("details/", invoice_views.BillingDetailsView.as_view()),
    path("invoices/", invoice_views.InvoiceListView.as_view()),
    path("invoices/<uuid:id>/link/", invoice_views.InvoiceLinkView.as_view()),
]
