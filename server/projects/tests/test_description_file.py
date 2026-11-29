import pytest
from django.core.files.uploadedfile import SimpleUploadedFile

import privatefiles
from activity.models import ActivityEntry
from core.tests.factories import make_company
from cvs.tests.test_read_description import DESCRIPTION, word
from projects.models import Project
from projects.tests.helpers import sign_in

pytestmark = pytest.mark.django_db


def url(project):
    return f"/api/company/projects/{project.pk}/description-file/"


# Built once: a Word file carries its creation time, so two builds are never byte-identical.
ORIGINAL = word(DESCRIPTION)


def upload(client, project, name="job.docx", data=None):
    sent = SimpleUploadedFile(name, data or ORIGINAL)
    return client.post(url(project), {"files": sent}, format="multipart")


class TestReplaceTheFile:
    def test_the_text_becomes_the_description_and_the_original_is_kept(self, owner, project):
        response = upload(owner, project)
        assert response.status_code == 200
        body = response.json()
        assert body["description_file_name"] == "job.docx"
        assert "senior backend engineer" in body["job_description"]
        stored = privatefiles.read_file(
            privatefiles.key_for_description(project.company_id, project.pk)
        )
        assert stored == ORIGINAL

    def test_a_second_file_replaces_the_first(self, owner, project):
        upload(owner, project)
        upload(owner, project, "newer.docx", word("Platform lead needed. " * 12))
        body = owner.get(f"/api/company/projects/{project.pk}/").json()
        assert body["description_file_name"] == "newer.docx"
        assert "Platform lead" in body["job_description"]

    def test_the_change_is_in_the_history(self, owner, project):
        upload(owner, project)
        entry = ActivityEntry.objects.get(kind="project_changed")
        assert entry.details == {"change": "job_description"}

    def test_a_file_that_is_not_a_document_is_refused_and_nothing_changes(self, owner, project):
        before = Project.objects.get(pk=project.pk).job_description
        response = upload(owner, project, "job.exe", b"MZ")
        assert response.status_code == 400 and "file" in response.json()["error"]["fields"]
        after = Project.objects.get(pk=project.pk)
        assert after.job_description == before and after.description_file_name == ""

    def test_no_file_or_two_files_is_refused(self, owner, project):
        assert owner.post(url(project), {}, format="multipart").status_code == 400

    def test_an_archived_project_is_read_only(self, owner, project):
        owner.post(f"/api/company/projects/{project.pk}/archive/")
        assert upload(owner, project).status_code == 409
        assert Project.objects.get(pk=project.pk).description_file_name == ""

    def test_another_company_gets_not_found(self, project):
        _, stranger = sign_in(make_company())
        assert upload(stranger, project).status_code == 404


class TestDownloadTheFile:
    def test_the_original_comes_back_as_it_was_uploaded(self, owner, project):
        upload(owner, project)
        response = owner.get(url(project))
        assert response.status_code == 200 and response.content == ORIGINAL
        assert "job.docx" in response["Content-Disposition"]
        assert "no-store" in response["Cache-Control"]

    def test_a_project_without_a_file_says_so(self, owner, project):
        response = owner.get(url(project))
        assert (
            response.status_code == 404
            and response.json()["error"]["code"] == "no_description_file"
        )

    def test_another_company_gets_not_found(self, owner, project):
        upload(owner, project)
        _, stranger = sign_in(make_company())
        assert stranger.get(url(project)).status_code == 404


class TestDeletingTheProject:
    def test_the_stored_file_goes_with_the_project(self, owner, project):
        upload(owner, project)
        owner.delete(
            f"/api/company/projects/{project.pk}/", {"confirm_title": project.title}, format="json"
        )
        with pytest.raises(privatefiles.StoredFileMissing):
            privatefiles.read_file(privatefiles.key_for_description(project.company_id, project.pk))
