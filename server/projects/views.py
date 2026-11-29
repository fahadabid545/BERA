from django.http import HttpResponse
from django.utils.http import content_disposition_header
from rest_framework import status
from rest_framework.decorators import api_view, authentication_classes, throttle_classes
from rest_framework.parsers import MultiPartParser
from rest_framework.response import Response

from companies.models import CompanyUser
from companies.role_matrix import require_action, roles_allowed
from core.errors import form_error
from core.throttles import DownloadThrottle, UploadThrottle, limited
from platform_settings.service import get_setting
from signin.authentication import CompanyAuthentication
from signin.company_views import CompanyObjectView

from .access import access_of, save_access
from .company_defaults import describe as describe_defaults
from .company_defaults import save_defaults
from .deletion import delete_project
from .description_file import read_description_file, save_description_file
from .duplication import duplicate_project
from .extraction import suggest_requirements
from .factor_settings import describe as describe_factors
from .factor_settings import save_factor_settings
from .history import history_of, record_change
from .listing import list_projects
from .models import Project
from .notices import notices_of, save_notices
from .ownership import change_project_owner
from .preferences import preferences_of, save_preferences
from .requirements import (
    confirm_requirements,
    list_requirements,
    near_duplicates,
    save_requirements,
    start_rereading,
)
from .rescoring import rescore_everything
from .scoring_settings import describe as describe_scoring
from .scoring_settings import save_scoring_settings
from .serializers import (
    AccessSerializer,
    ChangeProjectOwnerSerializer,
    CreateProjectSerializer,
    DeleteProjectSerializer,
    EditProjectSerializer,
    FactorSettingsSerializer,
    ListProjectsSerializer,
    NoticesSerializer,
    PauseUploadsSerializer,
    PreferencesSerializer,
    RescoreSerializer,
    SaveRequirementsSerializer,
    ScoringDefaultsSerializer,
    ScoringSettingsSerializer,
)
from .service import (
    archive_project,
    create_project,
    require_editable,
    restore_project,
    set_uploads_paused,
    update_project,
)


class ProjectList(CompanyObjectView):
    """Projects of the signed-in user's own company; the company is never taken from the
    request."""

    queryset = Project.objects.all()

    def permitted_roles(self):
        return roles_allowed("project.view" if self.request.method == "GET" else "project.create")

    def get(self, request):
        self.get_queryset()  # checks the company and the role
        serializer = ListProjectsSerializer(data=request.query_params)
        serializer.is_valid(raise_exception=True)
        return Response(list_projects(request.user.company_id, **serializer.validated_data))

    def post(self, request):
        self.get_queryset()  # checks the company and the role
        serializer = CreateProjectSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        values = serializer.validated_data
        project = create_project(
            CompanyUser.objects.get(pk=request.user.user_id),
            values["title"],
            values["job_description"],
            acknowledge_warnings=values["acknowledge_warnings"],
        )
        return Response({"id": str(project.id)}, status=status.HTTP_201_CREATED)


ACTION_FOR_METHOD = {
    "GET": "project.view",
    "PATCH": "project.edit",
    "DELETE": "project.delete",
    "POST": "project.archive",
}


def describe(project, user):
    return {
        "id": str(project.id),
        "title": project.title,
        "job_description": project.job_description,
        "status": project.status,
        "requirements_status": project.requirements_status,
        "updated_at": project.updated_at.isoformat(),
        # Only so the screen can hide Delete; the server refuses everyone but the owner.
        "may_delete": user.role in roles_allowed("project.delete"),
        "may_change_owner": user.role in roles_allowed("project.change_owner"),
        "owner_id": project.created_by_id,
        "uploads_paused": project.uploads_paused,
        "description_file_name": project.description_file_name,
        "preferences": preferences_of(project),
    }


def _requirements_body(project, items, warnings):
    """The list with where it stands: `drafting` (the AI is reading), `draft` (to be checked,
    with a notice when the AI could not help) or `confirmed`."""
    return {
        "requirements": items,
        "warnings": warnings,
        "status": project.requirements_status,
        "notice": project.requirements_notice,
        "refresh_seconds": get_setting("live_updates.max_delay_seconds"),
    }


class ProjectView(CompanyObjectView):
    """One project of the user's own company. Another company's project is "not found"."""

    queryset = Project.objects.all()

    def permitted_roles(self):
        return roles_allowed(ACTION_FOR_METHOD[self.request.method])


class ProjectDetail(ProjectView):
    def get(self, request, id):
        return Response(describe(self.get_object(), request.user))

    def patch(self, request, id):
        project = self.get_object()
        serializer = EditProjectSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        if not serializer.validated_data:
            raise form_error({"title": "Change the title or the job description."})
        asked = serializer.validated_data
        before = {name: getattr(project, name) for name in asked}
        updated = update_project(project.pk, project.company_id, **asked)
        actor = CompanyUser.objects.get(pk=request.user.user_id)
        for name, value in asked.items():
            if before[name] != value:
                record_change(actor, updated, name)
        return Response(describe(updated, request.user))

    def delete(self, request, id):
        project = self.get_object()
        serializer = DeleteProjectSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        if serializer.validated_data["confirm_title"] != project.title:
            raise form_error({"confirm_title": "Type the project title exactly to confirm."})
        delete_project(CompanyUser.objects.get(pk=request.user.user_id), project)
        return Response(status=status.HTTP_204_NO_CONTENT)


class ProjectDuplicate(ProjectView):
    """A copy of the project with its requirements and settings, and no CVs."""

    def permitted_roles(self):
        return roles_allowed("project.create")

    def post(self, request, id):
        copy = duplicate_project(
            CompanyUser.objects.get(pk=request.user.user_id), self.get_object()
        )
        return Response({"id": str(copy.id)}, status=status.HTTP_201_CREATED)


class ProjectHistory(ProjectView):
    """Who changed what on this project and when."""

    def permitted_roles(self):
        return roles_allowed("project.view")

    def get(self, request, id):
        return Response({"entries": history_of(self.get_object())})


class ProjectDescriptionFile(ProjectView):
    """The job description file: download the original, or replace it (its text becomes the
    project's job description)."""

    parser_classes = [MultiPartParser]

    def permitted_roles(self):
        return roles_allowed("project.view" if self.request.method == "GET" else "project.edit")

    def get_throttles(self):
        return [
            throttle()
            for throttle in limited(
                DownloadThrottle if self.request.method == "GET" else UploadThrottle
            )
        ]

    def get(self, request, id):
        data, name = read_description_file(self.get_object())
        response = HttpResponse(data, content_type="application/octet-stream")
        response["Content-Disposition"] = content_disposition_header(True, name)
        response["X-Content-Type-Options"] = "nosniff"
        response["Cache-Control"] = "private, no-store"
        return response

    def post(self, request, id):
        from cvs.description_reading import read_description_upload  # cvs builds on projects

        project = self.get_object()
        chosen = request.FILES.getlist("files")
        if len(chosen) != 1:
            raise form_error({"file": "Choose one file."})
        require_editable(project)
        read, _, data = read_description_upload(chosen[0])
        save_description_file(project, chosen[0].name, data)
        before = project.job_description
        updated = update_project(project.pk, project.company_id, job_description=read.text)
        if before != read.text:
            record_change(
                CompanyUser.objects.get(pk=request.user.user_id), updated, "job_description"
            )
        updated.refresh_from_db()
        return Response(describe(updated, request.user))


class ProjectAccessView(ProjectView):
    """Who may open this project. Only the company's owner reads or changes it."""

    def permitted_roles(self):
        return roles_allowed("project.change_owner")

    def get(self, request, id):
        return Response(access_of(self.get_object()))

    def put(self, request, id):
        serializer = AccessSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        values = serializer.validated_data
        project = save_access(
            CompanyUser.objects.get(pk=request.user.user_id),
            self.get_object(),
            values["everyone"],
            values["member_ids"],
        )
        return Response(access_of(project))


class ProjectNotices(ProjectView):
    """The signed-in person's own email choices for this project."""

    def permitted_roles(self):
        return roles_allowed("project.view")

    def get(self, request, id):
        person = CompanyUser.objects.get(pk=request.user.user_id)
        return Response(notices_of(self.get_object(), person))

    def put(self, request, id):
        serializer = NoticesSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        person = CompanyUser.objects.get(pk=request.user.user_id)
        return Response(save_notices(self.get_object(), person, serializer.validated_data))


class ProjectPreferences(ProjectView):
    """How the project's candidates are handled; only what is sent changes."""

    def permitted_roles(self):
        return roles_allowed("project.edit")

    def get(self, request, id):
        return Response(preferences_of(self.get_object()))

    def put(self, request, id):
        serializer = PreferencesSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        project = save_preferences(
            CompanyUser.objects.get(pk=request.user.user_id),
            self.get_object(),
            serializer.validated_data,
        )
        return Response(preferences_of(project))


class ProjectUploads(ProjectView):
    """Pauses or resumes new CV uploads for the project."""

    def permitted_roles(self):
        return roles_allowed("project.edit")

    def put(self, request, id):
        serializer = PauseUploadsSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        changed = set_uploads_paused(
            CompanyUser.objects.get(pk=request.user.user_id),
            self.get_object(),
            serializer.validated_data["paused"],
        )
        return Response(describe(changed, request.user))


class ProjectRescore(ProjectView):
    """Scores every CV of the project against every requirement again, after the person has seen
    how many CVs will run and the approximate cost."""

    def permitted_roles(self):
        return roles_allowed("project.edit")

    def post(self, request, id):
        project = self.get_object()
        serializer = RescoreSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        queued = rescore_everything(
            project.pk, project.company_id, serializer.validated_data["acknowledge_rescoring"]
        )
        return Response({"queued": queued}, status=status.HTTP_202_ACCEPTED)


class ProjectOwner(ProjectView):
    """Hands the project to another active team member (the company's owner decides)."""

    def permitted_roles(self):
        return roles_allowed("project.change_owner")

    def put(self, request, id):
        project = self.get_object()
        serializer = ChangeProjectOwnerSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        changed = change_project_owner(
            CompanyUser.objects.get(pk=request.user.user_id),
            project,
            serializer.validated_data["owner_id"],
        )
        return Response(describe(changed, request.user))


class ProjectArchive(ProjectView):
    def post(self, request, id):
        project = self.get_object()
        return Response(describe(archive_project(project.pk, project.company_id), request.user))


class ProjectRestore(ProjectView):
    def post(self, request, id):
        project = self.get_object()
        return Response(describe(restore_project(project.pk, project.company_id), request.user))


class ProjectRequirementSuggestions(ProjectView):
    """Asks the AI to propose requirements. Nothing is saved: the person edits and confirms."""

    def permitted_roles(self):
        return roles_allowed("project.edit")

    def post(self, request, id):
        return Response(suggest_requirements(self.get_object()))


class ProjectRequirements(ProjectView):
    """The project's requirements, read and saved as one list."""

    def permitted_roles(self):
        return roles_allowed("project.view" if self.request.method == "GET" else "project.edit")

    def get(self, request, id):
        project = self.get_object()
        items = list_requirements(project)
        return Response(_requirements_body(project, items, near_duplicates(items)))

    def put(self, request, id):
        project = self.get_object()
        serializer = SaveRequirementsSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        values = serializer.validated_data
        items, warnings = save_requirements(
            project.pk,
            project.company_id,
            values["requirements"],
            acknowledge_rescoring=values["acknowledge_rescoring"],
        )
        project.refresh_from_db()
        record_change(CompanyUser.objects.get(pk=request.user.user_id), project, "requirements")
        return Response(_requirements_body(project, items, warnings))


class ProjectRequirementsConfirm(ProjectView):
    """The person accepts the drafted list as it is, so CVs can be processed."""

    def permitted_roles(self):
        return roles_allowed("project.edit")

    def post(self, request, id):
        project = self.get_object()
        items = confirm_requirements(project.pk, project.company_id)
        project.refresh_from_db()
        return Response(_requirements_body(project, items, near_duplicates(items)))


class ProjectRequirementsReread(ProjectView):
    """Asks the AI to draft the list again while it is still a draft."""

    def permitted_roles(self):
        return roles_allowed("project.edit")

    def post(self, request, id):
        project = self.get_object()
        start_rereading(project.pk, project.company_id)
        project.refresh_from_db()
        return Response(_requirements_body(project, [], []), status=status.HTTP_202_ACCEPTED)


class ProjectScoringSettingsView(ProjectView):
    """The project's scoring settings, read and saved as a whole."""

    def permitted_roles(self):
        return roles_allowed("project.view" if self.request.method == "GET" else "project.edit")

    def get(self, request, id):
        return Response(describe_scoring(self.get_object()))

    def put(self, request, id):
        project = self.get_object()
        serializer = ScoringSettingsSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        saved = save_scoring_settings(project.pk, project.company_id, serializer.validated_data)
        record_change(CompanyUser.objects.get(pk=request.user.user_id), project, "scoring")
        return Response(saved)


class ProjectFactorSettingsView(ProjectView):
    """The project's extra scoring factors, read and saved as a whole."""

    def permitted_roles(self):
        return roles_allowed("project.view" if self.request.method == "GET" else "project.edit")

    def get(self, request, id):
        return Response(describe_factors(self.get_object()))

    def put(self, request, id):
        project = self.get_object()
        serializer = FactorSettingsSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        saved = save_factor_settings(project.pk, project.company_id, serializer.validated_data)
        record_change(CompanyUser.objects.get(pk=request.user.user_id), project, "factors")
        return Response(saved)


@api_view(["GET", "PUT"])
@authentication_classes([CompanyAuthentication])
@throttle_classes(limited())
def company_scoring_defaults(request):
    """What the company's new projects start with. Owner only; it never touches a project that
    already exists."""
    require_action(request.user, "settings.change")
    if request.method == "GET":
        return Response(describe_defaults(request.user.company_id))
    serializer = ScoringDefaultsSerializer(data=request.data)
    serializer.is_valid(raise_exception=True)
    return Response(
        save_defaults(
            CompanyUser.objects.get(pk=request.user.user_id),
            request.user.company_id,
            serializer.validated_data,
        )
    )
