from django.urls import path

from . import google_views, views

urlpatterns = [
    path("password-check/", views.check_password_rules),
    path("company/change-password/", views.change_company_password),
    path("company/login/", views.login_company),
    path("company/google/status/", google_views.google_status),
    path("company/google/start/", google_views.google_start),
    path("company/google/signup/", google_views.google_signup),
    path("company/google/", google_views.google_login),
    path("company/me/", views.company_me),
    path("company/status/", views.company_status),
    path("company/logout/", views.logout_company),
    path("company/logout-all/", views.logout_all_company),
    path("company/refresh/", views.refresh_company),
    path("admin/logout/", views.logout_admin),
    path("admin/logout-all/", views.logout_all_admin),
    path("admin/refresh/", views.refresh_admin),
]
