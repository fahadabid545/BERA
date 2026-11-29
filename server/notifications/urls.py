from django.urls import path

from . import views

urlpatterns = [
    path("notifications/", views.own_choices),
    path("inbox/", views.own_inbox),
    path("inbox/read/", views.read_own_inbox),
]
