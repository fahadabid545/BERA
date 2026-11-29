import io

import pytest
from docx import Document
from rest_framework.test import APIClient

import privatefiles
from cvs.models import CvFile, RequirementResult
from cvs.tests.test_candidate_detail import detail_url, judge, make_requirement
from cvs.tests.test_processing import Tenant, make_plan
from cvs.tests.test_ranked_list import add

pytestmark = pytest.mark.django_db

PARAGRAPHS = [
    "Senior backend engineer with eight years of experience building data services.",
    "Led a team of five developers and shipped the payments platform on time.",
    "Skills: Python, Django, PostgreSQL, Docker and continuous delivery pipelines.",
]


def word(paragraphs):
    document = Document()
    for paragraph in paragraphs:
        document.add_paragraph(paragraph)
    buffer = io.BytesIO()
    document.save(buffer)
    return buffer.getvalue()


@pytest.fixture
def tenant():
    return Tenant(make_plan())


@pytest.fixture
def stored(tenant):
    row = add(tenant, "jane.docx", 80)
    CvFile.objects.filter(pk=row.pk).update(file_type="docx")
    row.refresh_from_db()
    privatefiles.save_file(row.storage_key, word(PARAGRAPHS))
    return row


def quote(row, item, evidence, verdict="met"):
    result = judge(row, item, verdict)
    RequirementResult.objects.filter(pk=result.pk).update(evidence=evidence)
    return result


def highlights(tenant, row):
    response = tenant.client.get(detail_url(tenant, row, "cv-text/"))
    assert response.status_code == 200, response.content
    return response.json()


def marked(body):
    return [
        (piece["text"], piece["requirement_id"])
        for piece in body["segments"]
        if piece["requirement_id"]
    ]


class TestMarking:
    def test_the_text_comes_back_whole_with_the_quote_marked(self, tenant, stored):
        item = make_requirement(tenant, "Python")
        quote(stored, item, "Python, Django, PostgreSQL")
        body = highlights(tenant, stored)
        assert marked(body) == [("Python, Django, PostgreSQL", str(item.pk))]
        text = "".join(piece["text"] for piece in body["segments"])
        assert "Senior backend engineer" in text and "continuous delivery" in text
        assert body["unmatched"] == 0
        assert body["requirements"] == [{"id": str(item.pk), "text": "Python", "verdict": "met"}]

    def test_case_and_white_space_do_not_hide_a_quote(self, tenant, stored):
        item = make_requirement(tenant, "Leadership")
        quote(stored, item, "LED A  TEAM\nof five developers")
        assert marked(highlights(tenant, stored)) == [
            ("Led a team of five developers", str(item.pk))
        ]

    def test_a_quote_not_in_the_cv_is_counted_not_marked(self, tenant, stored):
        item = make_requirement(tenant, "Go")
        quote(stored, item, "five years of Go")
        body = highlights(tenant, stored)
        assert marked(body) == [] and body["unmatched"] == 1 and body["requirements"] == []

    def test_a_missing_requirement_has_nothing_to_mark(self, tenant, stored):
        judge(stored, make_requirement(tenant, "Go"), "missing")
        body = highlights(tenant, stored)
        assert marked(body) == [] and body["unmatched"] == 0

    def test_two_quotes_are_marked_in_reading_order(self, tenant, stored):
        first = make_requirement(tenant, "A", position=1)
        second = make_requirement(tenant, "B", position=2)
        quote(stored, second, "shipped the payments platform")
        quote(stored, first, "Senior backend engineer")
        assert [rid for _, rid in marked(highlights(tenant, stored))] == [
            str(first.pk),
            str(second.pk),
        ]

    def test_overlapping_quotes_keep_the_first_and_count_the_other(self, tenant, stored):
        first = make_requirement(tenant, "A", position=1)
        second = make_requirement(tenant, "B", position=2)
        quote(stored, first, "Led a team of five developers")
        quote(stored, second, "five developers and shipped")
        body = highlights(tenant, stored)
        assert [rid for _, rid in marked(body)] == [str(first.pk)] and body["unmatched"] == 1

    def test_regular_expression_characters_in_a_quote_are_plain_text(self, tenant, stored):
        item = make_requirement(tenant, "A")
        quote(stored, item, "(.*) [Python")
        assert highlights(tenant, stored)["unmatched"] == 1

    def test_a_cv_with_no_judgements_is_just_text(self, tenant, stored):
        body = highlights(tenant, stored)
        assert marked(body) == [] and len(body["segments"]) == 1


class TestRefusals:
    def test_a_missing_file_gives_a_clear_message(self, tenant):
        row = add(tenant, "gone.docx", 80)
        CvFile.objects.filter(pk=row.pk).update(file_type="docx")
        response = tenant.client.get(detail_url(tenant, row, "cv-text/"))
        assert response.status_code == 404
        assert response.json()["error"]["code"] == "cv_file_missing"

    def test_a_file_with_no_readable_text_says_so(self, tenant, stored):
        privatefiles.save_file(stored.storage_key, b"not a word file")
        response = tenant.client.get(detail_url(tenant, stored, "cv-text/"))
        assert response.status_code == 422
        assert response.json()["error"]["code"] == "cv_unreadable"

    def test_another_company_gets_not_found(self, tenant, stored):
        other = Tenant(make_plan())
        assert other.client.get(detail_url(tenant, stored, "cv-text/")).status_code == 404

    def test_a_candidate_of_another_project_is_not_found(self, tenant, stored):
        from projects.models import Project

        second = Project.objects.create(
            company=tenant.company, title="Other", job_description="x", reading_model="m",
            created_by=tenant.owner,
        )  # fmt: skip
        link = f"/api/company/projects/{second.pk}/candidates/{stored.candidate.pk}/cv-text/"
        assert tenant.client.get(link).status_code == 404

    def test_signed_out_is_refused(self, tenant, stored):
        assert APIClient().get(detail_url(tenant, stored, "cv-text/")).status_code == 401

    def test_staff_accounts_are_refused(self, tenant, stored):
        from ai.tests.test_model_settings import admin_client

        boss, _ = admin_client("super")
        assert boss.get(detail_url(tenant, stored, "cv-text/")).status_code in (401, 403)

    def test_the_answer_is_never_cached(self, tenant, stored):
        response = tenant.client.get(detail_url(tenant, stored, "cv-text/"))
        assert "no-store" in response["Cache-Control"]
