from django.urls import path

from . import views

urlpatterns = [
    path("", views.ProjectList.as_view()),
    path("<str:id>/", views.ProjectDetail.as_view()),
    path("<str:id>/archive/", views.ProjectArchive.as_view()),
    path("<str:id>/scoring/", views.ProjectScoringSettingsView.as_view()),
    path("<str:id>/factors/", views.ProjectFactorSettingsView.as_view()),
    path("<str:id>/preferences/", views.ProjectPreferences.as_view()),
    path("<str:id>/uploads/", views.ProjectUploads.as_view()),
    path("<str:id>/rescore/", views.ProjectRescore.as_view()),
    path("<str:id>/description-file/", views.ProjectDescriptionFile.as_view()),
    path("<str:id>/notices/", views.ProjectNotices.as_view()),
    path("<str:id>/access/", views.ProjectAccessView.as_view()),
    path("<str:id>/history/", views.ProjectHistory.as_view()),
    path("<str:id>/owner/", views.ProjectOwner.as_view()),
    path("<str:id>/duplicate/", views.ProjectDuplicate.as_view()),
    path("<str:id>/requirements/", views.ProjectRequirements.as_view()),
    path("<str:id>/requirements/confirm/", views.ProjectRequirementsConfirm.as_view()),
    path("<str:id>/requirements/reread/", views.ProjectRequirementsReread.as_view()),
    path("<str:id>/requirements/suggest/", views.ProjectRequirementSuggestions.as_view()),
    path("<str:id>/restore/", views.ProjectRestore.as_view()),
]
