import io
import uuid
import zipfile
from pathlib import Path

import pytest
from django.core.files.uploadedfile import SimpleUploadedFile
from django.utils import timezone
from rest_framework.test import APIClient

import privatefiles as storage
from core import middleware
from core.tests.factories import make_company, make_company_user, start_session_for
from cvs.models import CvFile
from cvs.tests.files import make_docx, make_encrypted_docx, make_pdf
from plans import subscriptions as subs
from plans.models import Plan
from platform_settings.models import PlatformSetting
from platform_settings.service import clear_cache
from projects.models import Project
from usage import service as usage

pytestmark = pytest.mark.django_db

PDF = make_pdf()


def different(name):
    """A valid PDF that differs from every other one, so it is not taken for a repeat."""
    return make_pdf(text=f"Experienced engineer {name}")


def docx_bytes():
    return make_docx()


def sign_in(company, role="owner"):
    person = make_company_user(company, role=role)
    issued = start_session_for(user_id=person.pk, role=role, company_id=company.pk, kind="company")
    return person, APIClient(HTTP_AUTHORIZATION=f"Bearer {issued.access_token}")


def set_setting(key, value):
    PlatformSetting.objects.update_or_create(key=key, defaults={"value": value})
    clear_cache()


def make_plan(cvs_per_month=100, cvs_per_project=50, name="Basic", price=10):
    return Plan.objects.create(
        name=name,
        status="active",
        price_usd=price,
        cvs_per_month=cvs_per_month,
        cvs_per_project=cvs_per_project,
        max_projects=5,
        max_team_accounts=3,
        max_top_n=10,
    )


@pytest.fixture
def company():
    company = make_company()
    now = timezone.now()
    subs.activate(
        company.pk, make_plan(), period_start=now, period_end=now + timezone.timedelta(days=30)
    )
    return company


@pytest.fixture
def signed_in(company):
    return sign_in(company)


@pytest.fixture
def client(signed_in):
    return signed_in[1]


@pytest.fixture
def project(company, signed_in):
    return Project.objects.create(
        company=company,
        title="Backend engineer",
        job_description="text",
        reading_model="m",
        created_by=signed_in[0],
    )


def url(project):
    return f"/api/company/projects/{project.pk}/cvs/"


def upload(client, project, *files, batch=None):
    sent = [SimpleUploadedFile(name, data) for name, data in files]
    body = {"files": sent, **({"batch": batch} if batch else {})}
    return client.post(url(project), body, format="multipart")


def results(response):
    return [(r["name"], r["status"], r["code"]) for r in response.json()["results"]]


def stored_files(root):
    return sorted(path for path in Path(root).rglob("*") if path.is_file())


class TestRules:
    def test_the_screen_can_read_what_is_allowed(self, client, project):
        assert client.get(url(project)).json() == {
            "allowed_types": ["pdf", "docx"],
            "max_file_size_mb": 10,
            "max_files_per_batch": 30,
            "max_files_in_progress": 60,
            "files_in_progress": 0,
            "parallel_uploads": 3,
            "blocked": None,
        }

    def test_it_says_when_the_month_s_allowance_is_used(self, company, client, project):
        Plan.objects.update(cvs_per_month=0)
        make_plan(cvs_per_month=500, name="Bigger", price=99)
        blocked = client.get(url(project)).json()["blocked"]
        assert (blocked["code"], blocked["prompt"]) == ("monthly_cv_limit_reached", "upgrade")

    def test_it_says_when_the_subscription_has_ended(self, company, client, project):
        subs.expire(company.pk)
        blocked = client.get(url(project)).json()["blocked"]
        assert (blocked["code"], blocked["prompt"]) == ("subscription_expired", "renewal")


class TestAccepting:
    def test_pdf_and_docx_are_accepted_and_held_for_confirmation(
        self, company, client, project, settings
    ):
        response = upload(client, project, ("a.pdf", different("a.pdf")), ("b.docx", docx_bytes()))
        assert response.status_code == 200
        assert results(response) == [("a.pdf", "accepted", ""), ("b.docx", "accepted", "")]
        rows = CvFile.objects.filter(project=project)
        assert {row.status for row in rows} == {"awaiting_confirmation"}
        assert {row.file_type for row in rows} == {"pdf", "docx"}
        assert len(stored_files(settings.PRIVATE_FILES_ROOT)) == 2

    def test_the_stored_file_is_the_uploaded_one(self, client, project):
        upload(client, project, ("a.pdf", PDF))
        row = CvFile.objects.get(project=project)
        assert storage.read_file(row.storage_key) == PDF
        assert row.size_bytes == len(PDF)

    def test_each_accepted_file_is_counted_as_waiting_not_scored(self, company, client, project):
        upload(client, project, ("a.pdf", different("a.pdf")), ("b.pdf", different("b.pdf")))
        assert usage.waiting_cvs(company.pk) == 2
        assert usage.current_usage(company.pk)["cvs_scored"] == 0

    def test_the_file_belongs_to_the_projects_company_and_the_uploader(
        self, company, signed_in, client, project
    ):
        upload(client, project, ("a.pdf", different("a.pdf")))
        row = CvFile.objects.get(project=project)
        assert (row.company_id, row.uploaded_by_id) == (company.pk, signed_in[0].pk)

    def test_a_member_may_upload(self, company, project):
        _, member = sign_in(company, role="member")
        assert results(upload(member, project, ("a.pdf", different("a.pdf")))) == [
            ("a.pdf", "accepted", "")
        ]

    def test_a_file_name_can_never_choose_where_it_is_saved(self, client, project, settings):
        upload(client, project, ("../../evil.pdf", different("../../evil.pdf")))
        row = CvFile.objects.get(project=project)
        assert row.original_name == "evil.pdf"
        root = Path(settings.PRIVATE_FILES_ROOT).resolve()
        assert all(root in path.resolve().parents for path in stored_files(root))
        assert "evil" not in row.storage_key

    def test_the_type_is_not_case_sensitive(self, client, project):
        assert results(upload(client, project, ("CV.PDF", PDF)))[0][1] == "accepted"

    def test_nothing_chosen_is_a_form_mistake(self, client, project):
        response = client.post(url(project), {}, format="multipart")
        assert response.status_code == 400
        assert "files" in response.json()["error"]["fields"]


class TestEachProblemHasItsOwnMessageWhileGoodFilesContinue:
    def run(self, client, project, bad):
        response = upload(
            client,
            project,
            ("good.pdf", different("good.pdf")),
            bad,
            ("also-good.docx", docx_bytes()),
        )
        rows = response.json()["results"]
        assert [r["status"] for r in rows] == ["accepted", "rejected", "accepted"]
        assert CvFile.objects.filter(project=project).count() == 2
        return rows[1]

    def test_wrong_type(self, client, project):
        row = self.run(client, project, ("notes.txt", b"hello"))
        assert (row["code"], row["message"]) == (
            "wrong_type",
            "Only PDF or DOCX files can be uploaded.",
        )

    def test_no_extension(self, client, project):
        assert self.run(client, project, ("resume", PDF))["code"] == "wrong_type"

    def test_empty(self, client, project):
        row = self.run(client, project, ("empty.pdf", b""))
        assert (row["code"], row["message"]) == ("empty", "This file is empty.")

    def test_too_large(self, client, project):
        set_setting("uploads.max_file_size_mb", 1)
        row = self.run(client, project, ("big.pdf", PDF + b"0" * (1024 * 1024)))
        assert (row["code"], row["message"]) == ("too_large", "This file is larger than 1 MB.")

    def test_exactly_the_size_limit_is_allowed(self, client, project):
        set_setting("uploads.max_file_size_mb", 1)
        data = PDF + b"0" * (1024 * 1024 - len(PDF))
        assert len(data) == 1024 * 1024
        assert results(upload(client, project, ("edge.pdf", data)))[0][1] == "accepted"

    def test_damaged_pdf(self, client, project):
        row = self.run(client, project, ("broken.pdf", b"%PDF-1.7\n" + b"\xff garbage" * 100))
        assert (row["code"], row["message"]) == (
            "damaged",
            "This file looks damaged and could not be read.",
        )

    def test_a_cut_off_pdf_is_damaged(self, client, project):
        assert self.run(client, project, ("cut.pdf", PDF[:200]))["code"] == "damaged"

    def test_a_renamed_file_is_refused(self, client, project):
        row = self.run(client, project, ("not-a-pdf.pdf", b"just some text"))
        assert row["code"] == "type_mismatch"

    def test_a_scanned_pdf_gets_its_own_message(self, client, project):
        from pypdf import PdfWriter

        writer = PdfWriter()
        writer.add_blank_page(612, 792)
        buffer = io.BytesIO()
        writer.write(buffer)
        row = self.run(client, project, ("scan.pdf", buffer.getvalue()))
        assert (row["code"], row["message"]) == (
            "scanned_image",
            "This looks like a scanned image. Please upload a text-based PDF or a Word file.",
        )

    def test_a_word_file_with_macros_is_refused(self, client, project):
        data = make_docx(extra_parts={"word/vbaProject.bin": b"x"})
        assert self.run(client, project, ("macro.docx", data))["code"] == "active_content"

    def test_damaged_docx(self, client, project):
        assert self.run(client, project, ("broken.docx", docx_bytes()[:60]))["code"] == "damaged"

    def test_a_zip_that_is_not_a_word_file_is_refused(self, client, project):
        buffer = io.BytesIO()
        with zipfile.ZipFile(buffer, "w") as archive:
            archive.writestr("other.txt", "x")
        assert self.run(client, project, ("odd.docx", buffer.getvalue()))["code"] == "type_mismatch"

    def test_password_protected_pdf(self, client, project):
        from pypdf import PdfWriter

        writer = PdfWriter()
        writer.add_blank_page(612, 792)
        writer.encrypt("secret")
        buffer = io.BytesIO()
        writer.write(buffer)
        row = self.run(client, project, ("locked.pdf", buffer.getvalue()))
        assert (row["code"], row["message"]) == (
            "password_protected",
            "This file is password protected. Remove the password and upload it again.",
        )

    def test_password_protected_docx(self, client, project):
        row = self.run(client, project, ("locked.docx", make_encrypted_docx()))
        assert row["code"] == "password_protected"

    def test_a_refused_file_leaves_nothing_behind(self, client, project, settings):
        upload(client, project, ("notes.txt", b"hello"), ("empty.pdf", b""))
        assert not CvFile.objects.exists()
        assert stored_files(settings.PRIVATE_FILES_ROOT) == []


class TestPageNotice:
    def test_a_long_cv_is_accepted_with_a_notice_and_its_page_count_is_kept(self, client, project):
        row = upload(client, project, ("long.pdf", make_pdf(pages=16))).json()["results"][0]
        assert row["status"] == "accepted"
        assert row["notice"] == "This CV has 16 pages. Only the first 15 are read."
        assert CvFile.objects.get(project=project).page_count == 16

    def test_a_short_cv_has_no_notice(self, client, project):
        row = upload(client, project, ("a.pdf", different("a.pdf"))).json()["results"][0]
        assert row["notice"] == ""
        assert CvFile.objects.get(project=project).page_count == 1


class TestTooManyFiles:
    def test_a_batch_over_the_limit_is_refused_as_a_whole(self, client, project):
        set_setting("uploads.max_files_per_batch", 3)
        response = upload(client, project, *[(f"{n}.pdf", different(f"{n}.pdf")) for n in range(4)])
        assert response.status_code == 400
        error = response.json()["error"]
        assert error["code"] == "too_many_files"
        assert "Only 3 files" in error["message"]
        assert CvFile.objects.count() == 0  # nothing accepted partly

    def test_a_batch_at_the_limit_is_accepted(self, client, project):
        set_setting("uploads.max_files_per_batch", 3)
        response = upload(client, project, *[(f"{n}.pdf", different(f"{n}.pdf")) for n in range(3)])
        assert [r["status"] for r in response.json()["results"]] == ["accepted"] * 3

    def test_files_sent_one_by_one_under_one_batch_id_stop_at_the_limit(self, client, project):
        set_setting("uploads.max_files_per_batch", 2)
        batch = str(uuid.uuid4())
        for n in range(2):
            sent = upload(client, project, (f"{n}.pdf", different(f"{n}.pdf")), batch=batch)
            assert sent.status_code == 200
        refused = upload(client, project, ("x.pdf", different("x.pdf")), batch=batch)
        assert refused.status_code == 400
        assert refused.json()["error"]["code"] == "too_many_files"
        assert CvFile.objects.count() == 2

    def test_a_batch_of_31_is_refused_whole_with_the_default_limit(self, client, project):
        files = [(f"{n}.pdf", b"x") for n in range(31)]
        response = upload(client, project, *files)
        assert response.status_code == 400
        assert response.json()["error"]["code"] == "too_many_files"
        assert "Only 30 files" in response.json()["error"]["message"]
        assert CvFile.objects.count() == 0

    def test_a_batch_of_nothing_is_refused(self, client, project):
        assert upload(client, project).status_code == 400
        assert CvFile.objects.count() == 0


class TestFilesInProgress:
    def make(self, client, project, count, start=0):
        files = [(f"{n}.pdf", different(f"{n}.pdf")) for n in range(start, start + count)]
        return upload(client, project, *files)

    def test_an_extra_batch_over_the_limit_is_refused_whole_and_says_what_to_wait_for(
        self, client, project
    ):
        set_setting("uploads.max_files_in_progress_per_user", 5)
        assert self.make(client, project, 3).status_code == 200
        refused = self.make(client, project, 3, start=10)
        assert refused.status_code == 409
        error = refused.json()["error"]
        assert error["code"] == "too_many_in_progress"
        assert "already have 3 files waiting or being processed" in error["message"]
        assert "at most 5" in error["message"]
        assert "wait for some to finish" in error["message"]
        assert CvFile.objects.count() == 3  # nothing of the refused batch was kept

    def test_what_is_refused_leaves_no_file_in_storage(self, client, project, settings):
        set_setting("uploads.max_files_in_progress_per_user", 2)
        self.make(client, project, 2)
        self.make(client, project, 1, start=10)
        assert len(stored_files(settings.PRIVATE_FILES_ROOT)) == 2

    def test_a_batch_that_just_fits_is_accepted(self, client, project):
        set_setting("uploads.max_files_in_progress_per_user", 5)
        assert self.make(client, project, 3).status_code == 200
        assert self.make(client, project, 2, start=10).status_code == 200

    def test_finished_files_no_longer_count(self, client, project):
        set_setting("uploads.max_files_in_progress_per_user", 3)
        self.make(client, project, 3)
        CvFile.objects.update(status="done")
        assert self.make(client, project, 3, start=10).status_code == 200

    def test_each_person_has_their_own_allowance(self, company, client, project):
        set_setting("uploads.max_files_in_progress_per_user", 3)
        self.make(client, project, 3)
        colleague = make_company_user(company, role="member")
        issued = start_session_for(
            user_id=colleague.pk, role="member", company_id=company.pk, kind="company"
        )
        other = APIClient(HTTP_AUTHORIZATION=f"Bearer {issued.access_token}")
        assert self.make(other, project, 3, start=10).status_code == 200

    def test_the_screen_is_told_the_limit_and_what_is_used(self, client, project):
        self.make(client, project, 2)
        rules = client.get(url(project)).json()
        assert (rules["max_files_in_progress"], rules["files_in_progress"]) == (60, 2)


class TestPlanLimits:
    def test_the_monthly_limit_stops_the_files_beyond_it_with_the_upgrade_prompt(
        self, company, client, project
    ):
        Plan.objects.update(cvs_per_month=2)
        make_plan(cvs_per_month=500, name="Bigger", price=99)
        response = upload(client, project, *[(f"{n}.pdf", different(f"{n}.pdf")) for n in range(3)])
        rows = response.json()["results"]
        assert [r["status"] for r in rows] == ["accepted", "accepted", "rejected"]
        assert rows[2]["code"] == "monthly_cv_limit_reached"
        assert rows[2]["prompt"] == "upgrade"
        assert CvFile.objects.count() == 2

    def test_the_per_project_limit_applies_to_what_is_already_there(self, client, project):
        Plan.objects.update(cvs_per_project=3)
        upload(client, project, ("a.pdf", different("a.pdf")), ("b.pdf", different("b.pdf")))
        rows = upload(
            client, project, ("c.pdf", different("c.pdf")), ("d.pdf", different("d.pdf"))
        ).json()["results"]
        assert [r["status"] for r in rows] == ["accepted", "rejected"]
        assert rows[1]["code"] == "project_cv_limit_reached"

    def test_another_project_has_its_own_project_limit(self, company, signed_in, client, project):
        Plan.objects.update(cvs_per_project=1)
        other = Project.objects.create(
            company=company,
            title="B",
            job_description="t",
            reading_model="m",
            created_by=signed_in[0],
        )
        upload(client, project, ("a.pdf", different("a.pdf")))
        assert results(upload(client, other, ("b.pdf", different("b.pdf"))))[0][1] == "accepted"

    def test_an_ended_subscription_shows_the_renewal_prompt(self, company, client, project):
        subs.expire(company.pk)
        row = upload(client, project, ("a.pdf", different("a.pdf"))).json()["results"][0]
        assert (row["status"], row["prompt"]) == ("rejected", "renewal")
        assert not CvFile.objects.exists()

    def test_refused_files_are_not_counted(self, company, client, project):
        Plan.objects.update(cvs_per_month=1)
        upload(client, project, ("notes.txt", b"x"), ("empty.pdf", b""))
        assert usage.waiting_cvs(company.pk) == 0
        assert results(upload(client, project, ("a.pdf", different("a.pdf"))))[0][1] == "accepted"


class TestUploadRateLimit:
    def test_files_are_counted_one_by_one_against_the_allowance(self, client, project):
        set_setting("rate_limits.upload_files_per_10_minutes", 3)
        assert (
            upload(
                client, project, ("a.pdf", different("a.pdf")), ("b.pdf", different("b.pdf"))
            ).status_code
            == 200
        )
        response = upload(
            client, project, ("c.pdf", different("c.pdf")), ("d.pdf", different("d.pdf"))
        )
        assert response.status_code == 429
        assert response.json()["error"]["code"] == "too_many_requests"
        assert CvFile.objects.count() == 2

    def test_the_allowance_belongs_to_the_company(self, company, client, project):
        set_setting("rate_limits.upload_files_per_10_minutes", 1)
        upload(client, project, ("a.pdf", different("a.pdf")))
        other = make_company()
        now = timezone.now()
        subs.activate(
            other.pk,
            Plan.objects.first(),
            period_start=now,
            period_end=now + timezone.timedelta(days=30),
        )
        stranger, theirs = sign_in(other)
        their_project = Project.objects.create(
            company=other,
            title="T",
            job_description="t",
            reading_model="m",
            created_by=stranger,
        )
        assert upload(theirs, their_project, ("a.pdf", different("a.pdf"))).status_code == 200

    def test_the_default_is_100_files_per_10_minutes(self):
        from core.rate_limits import UPLOADS
        from platform_settings.service import get_setting

        assert (get_setting(UPLOADS.setting_key), UPLOADS.window_seconds) == (100, 600)


class TestAccess:
    def test_an_archived_project_takes_no_uploads(self, client, project):
        Project.objects.filter(pk=project.pk).update(status="archived")
        response = upload(client, project, ("a.pdf", different("a.pdf")))
        assert response.status_code == 409
        assert response.json()["error"]["code"] == "project_archived"
        assert not CvFile.objects.exists()

    def test_a_paused_project_takes_no_uploads_and_says_so_in_the_rules(self, client, project):
        Project.objects.filter(pk=project.pk).update(uploads_paused=True)
        blocked = client.get(url(project)).json()["blocked"]
        assert (blocked["code"], blocked["prompt"]) == ("uploads_paused", None)
        response = upload(client, project, ("a.pdf", different("a.pdf")))
        assert response.status_code == 409
        assert response.json()["error"]["code"] == "uploads_paused"
        assert not CvFile.objects.exists()

    def test_resuming_lets_uploads_in_again(self, client, project):
        Project.objects.filter(pk=project.pk).update(uploads_paused=True)
        client.put(f"/api/company/projects/{project.pk}/uploads/", {"paused": False}, format="json")
        assert upload(client, project, ("a.pdf", different("a.pdf"))).status_code == 200

    def test_nobody_signed_in_is_refused(self, project):
        response = APIClient().post(url(project), {}, format="multipart")
        assert response.status_code == 401

    def test_another_companys_project_is_not_found_and_nothing_is_saved(self, client, settings):
        stranger = make_company()
        theirs = Project.objects.create(
            company=stranger,
            title="T",
            job_description="t",
            reading_model="m",
            created_by=make_company_user(stranger),
        )
        assert upload(client, theirs, ("a.pdf", different("a.pdf"))).status_code == 404
        assert client.get(url(theirs)).status_code == 404
        assert not CvFile.objects.exists()
        assert stored_files(settings.PRIVATE_FILES_ROOT) == []

    def test_the_company_cannot_be_chosen_in_the_request(self, company, client, project):
        other = make_company()
        sent = SimpleUploadedFile("a.pdf", different("a.pdf"))
        client.post(url(project), {"files": [sent], "company": str(other.pk)}, format="multipart")
        assert CvFile.objects.get().company_id == company.pk


class TestAnotherCompany:
    def test_a_file_always_belongs_to_the_projects_company(self, company, client, project):
        upload(client, project, ("a.pdf", different("a.pdf")))
        assert CvFile.objects.get().company_id == company.pk

    def test_the_limit_counts_only_the_own_company(self, company, client, project):
        Plan.objects.update(cvs_per_month=1)
        other = make_company()
        now = timezone.now()
        subs.activate(
            other.pk,
            Plan.objects.first(),
            period_start=now,
            period_end=now + timezone.timedelta(days=30),
        )
        stranger, theirs = sign_in(other)
        their_project = Project.objects.create(
            company=other,
            title="T",
            job_description="t",
            reading_model="m",
            created_by=stranger,
        )
        upload(theirs, their_project, ("a.pdf", different("a.pdf")))
        assert results(upload(client, project, ("b.pdf", different("b.pdf"))))[0][1] == "accepted"


class TestStorageFailures:
    @pytest.fixture(autouse=True)
    def no_waiting(self, monkeypatch):
        monkeypatch.setattr("privatefiles.service.time.sleep", lambda seconds: None)

    def break_storage_for(self, monkeypatch, bad_key_part=None):
        """Every attempt to save fails (or only for keys holding `bad_key_part`)."""
        from privatefiles import local
        from privatefiles.errors import StorageError

        real = local.save

        def flaky(key, data):
            if bad_key_part is None or bad_key_part in key:
                raise StorageError
            real(key, data)

        monkeypatch.setattr(local, "save", flaky)

    def test_a_file_the_store_cannot_take_is_shown_as_failed_and_others_go_on(
        self, company, client, project, settings, monkeypatch
    ):
        from privatefiles import local
        from privatefiles.errors import StorageError

        real, calls = local.save, []

        def second_file_fails(key, data):
            calls.append(key)
            if len(calls) in (2, 3, 4):  # the second file, on every attempt
                raise StorageError
            real(key, data)

        monkeypatch.setattr(local, "save", second_file_fails)
        response = upload(
            client,
            project,
            ("a.pdf", different("a.pdf")),
            ("b.pdf", different("b.pdf")),
            ("c.pdf", different("c.pdf")),
        )
        rows = response.json()["results"]
        assert [r["status"] for r in rows] == ["accepted", "failed", "accepted"]
        assert rows[1]["code"] == "storage_failed"
        assert rows[1]["message"] == "This file could not be saved. Please try again."
        assert CvFile.objects.count() == 2
        assert usage.waiting_cvs(company.pk) == 2
        assert len(stored_files(settings.PRIVATE_FILES_ROOT)) == 2

    def test_the_store_is_tried_again_before_giving_up(self, client, project, monkeypatch):
        from privatefiles import local
        from privatefiles.errors import StorageError

        real, attempts = local.save, []

        def works_on_the_third_try(key, data):
            attempts.append(key)
            if len(attempts) < 3:
                raise StorageError
            real(key, data)

        monkeypatch.setattr(local, "save", works_on_the_third_try)
        assert results(upload(client, project, ("a.pdf", different("a.pdf"))))[0][1] == "accepted"
        assert len(attempts) == 3

    def test_a_failed_file_counts_for_nothing(self, company, client, project, monkeypatch):
        self.break_storage_for(monkeypatch)
        upload(client, project, ("a.pdf", different("a.pdf")))
        assert not CvFile.objects.exists()
        assert usage.waiting_cvs(company.pk) == 0

    def test_if_recording_fails_part_way_no_file_stays_behind(
        self, company, client, project, settings, monkeypatch
    ):
        def explode(*args, **kwargs):
            raise RuntimeError("database trouble")

        monkeypatch.setattr(usage, "accept_cv", explode)
        client.raise_request_exception = False
        response = upload(
            client, project, ("a.pdf", different("a.pdf")), ("b.pdf", different("b.pdf"))
        )
        assert response.status_code == 500
        assert "database" not in response.content.decode()
        assert not CvFile.objects.exists()
        assert stored_files(settings.PRIVATE_FILES_ROOT) == []

    def test_files_over_a_limit_are_not_left_in_storage(self, client, project, settings):
        Plan.objects.update(cvs_per_month=1)
        upload(client, project, ("a.pdf", different("a.pdf")), ("b.pdf", different("b.pdf")))
        assert len(stored_files(settings.PRIVATE_FILES_ROOT)) == 1


class TestDeletingTheProject:
    def test_the_files_are_removed_from_storage_and_usage_history_stays(
        self, company, signed_in, client, project, settings
    ):
        other = Project.objects.create(
            company=company,
            title="Other",
            job_description="t",
            reading_model="m",
            created_by=signed_in[0],
        )
        upload(client, project, ("a.pdf", different("a.pdf")), ("b.pdf", different("b.pdf")))
        upload(client, other, ("c.pdf", different("c.pdf")))
        response = client.delete(
            f"/api/company/projects/{project.pk}/", {"confirm_title": project.title}, format="json"
        )
        assert response.status_code == 204
        assert not CvFile.objects.filter(project_id=project.pk).exists()
        assert CvFile.objects.filter(project=other).count() == 1
        assert len(stored_files(settings.PRIVATE_FILES_ROOT)) == 1
        assert usage.waiting_cvs(company.pk) == 3


class TestRequestSize:
    def test_the_upload_route_allows_big_requests_other_routes_do_not(self):
        form = middleware.largest_allowed_request_bytes("/api/company/projects/")
        upload_size = middleware.largest_allowed_request_bytes("/api/company/projects/abc/cvs/")
        assert upload_size == 10 * 30 * 1024 * 1024
        assert upload_size > form
        assert middleware.largest_allowed_request_bytes("/api/company/projects/abc/") == form
        assert middleware.largest_allowed_request_bytes("/api/company/projects/abc/cvs/x/") == form


class TestClosedProject:
    def test_a_project_past_its_close_date_takes_no_uploads(self, client, project):
        from datetime import timedelta

        from django.utils import timezone

        Project.objects.filter(pk=project.pk).update(
            closes_on=timezone.now().date() - timedelta(days=1)
        )
        assert client.get(url(project)).json()["blocked"]["code"] == "project_closed"
        response = upload(client, project, ("a.pdf", different("a.pdf")))
        assert response.status_code == 409
        assert response.json()["error"]["code"] == "project_closed"
        assert not CvFile.objects.exists()
