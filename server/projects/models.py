from django.db import models
from django.db.models import Max, Q

from core.models import CompanyOwnedModel
from platform_settings.definitions import DEFINITIONS
from platform_settings.service import get_setting


class Project(CompanyOwnedModel):
    class Status(models.TextChoices):
        ACTIVE = "active"
        ARCHIVED = "archived"

    class RequirementsStatus(models.TextChoices):
        """The AI is reading the job description; its draft waits to be checked; or the person
        has confirmed the list. CVs are processed only once it is confirmed."""

        DRAFTING = "drafting"
        DRAFT = "draft"
        CONFIRMED = "confirmed"

    """One job opening. Lengths are limited by platform settings when it is written, so the
    columns are plain text and a changed limit needs no migration.

    The reading and scoring models and the two prompt versions are the defaults at the moment of
    creation. They change only by an admin action (a replacement for a disabled model, or moving
    the project to another prompt version), so a project is always read the way it was
    first set up."""

    title = models.TextField()
    job_description = models.TextField()
    reading_model = models.CharField(max_length=100)
    scoring_model = models.CharField(
        max_length=100, default=DEFINITIONS["ai.scoring_model"].default
    )
    reading_prompt_version = models.PositiveIntegerField(
        default=DEFINITIONS["ai.reading_prompt_version"].default
    )
    scoring_prompt_version = models.PositiveIntegerField(
        default=DEFINITIONS["ai.scoring_prompt_version"].default
    )
    # The name of the job description file the person uploaded; the file itself is in private
    # storage (see `description_file.py`). Empty when the description was typed.
    description_file_name = models.TextField(blank=True, default="")
    # The last day CVs are accepted (None: no end), and how long this project keeps its CVs
    # (None: the company's retention period; it is never longer than that).
    closes_on = models.DateField(null=True, blank=True)
    keep_cvs_days = models.PositiveIntegerField(null=True, blank=True)
    # When set, only the owners and the members named in `ProjectMember` can open the project.
    restricted = models.BooleanField(default=False)
    # Free tags the team uses to sort its projects; the company-wide list is read from these.
    labels = models.JSONField(default=list, blank=True)
    # The project's number within its company, behind the key prefix (see `key`): one more than
    # the company's highest.
    number = models.PositiveIntegerField(editable=False)
    created_by = models.ForeignKey(
        "companies.CompanyUser", on_delete=models.PROTECT, related_name="+"
    )
    status = models.CharField(max_length=20, choices=Status.choices, default=Status.ACTIVE)
    requirements_status = models.CharField(
        max_length=20, choices=RequirementsStatus.choices, default=RequirementsStatus.CONFIRMED
    )
    # The starting choice of "Hide contact details" when a report is shared.
    hide_contact_by_default = models.BooleanField(default=False)
    # A new candidate whose first score reaches the strong-match threshold starts as Shortlisted.
    auto_shortlist = models.BooleanField(default=False)
    # A new candidate whose first score is below this goes straight to Rejected; empty is off.
    auto_reject_below = models.PositiveSmallIntegerField(null=True)
    # While set, no new CVs are accepted; what is already uploaded carries on.
    uploads_paused = models.BooleanField(default=False)
    # Words for the person when the AI could not draft the list; empty otherwise.
    requirements_notice = models.TextField(blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        constraints = [
            models.CheckConstraint(
                condition=Q(status__in=["active", "archived"]), name="project_status_is_known"
            ),
            models.UniqueConstraint(fields=["company", "number"], name="project_number_in_company"),
        ]

    def save(self, *args, **kwargs):
        if self._state.adding and self.number is None:
            # The company row is locked while a project is created (see `service.create_project`),
            # so two creations cannot take the same number.
            last = Project.objects.filter(company_id=self.company_id).aggregate(Max("number"))
            self.number = (last["number__max"] or 0) + 1
        super().save(*args, **kwargs)

    @property
    def key(self):
        return f"{get_setting('projects.key_prefix')}-{self.number}"


class Requirement(CompanyOwnedModel):
    """One thing a project asks for. The order is the order the person arranged them in.
    Lengths and the weight range are limited by platform settings when written."""

    class Kind(models.TextChoices):
        MUST = "must"
        NICE = "nice"

    project = models.ForeignKey(Project, on_delete=models.PROTECT, related_name="requirements")
    position = models.PositiveIntegerField()
    kind = models.CharField(max_length=10, choices=Kind.choices)
    text = models.TextField()
    weight = models.PositiveSmallIntegerField()
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["position", "created_at"]
        constraints = [
            models.CheckConstraint(
                condition=Q(kind__in=["must", "nice"]), name="requirement_kind_is_known"
            ),
            models.CheckConstraint(condition=Q(weight__gte=1), name="requirement_weight_positive"),
        ]


class ProjectScoringSettings(CompanyOwnedModel):
    """How one project's scores are calculated. A project with no row follows the scoring
    defaults (platform settings today, the company's own later). The weights always total 100;
    the percent limits and the plan's top-N cap are checked in `scoring_settings.py`."""

    project = models.OneToOneField(Project, on_delete=models.PROTECT, related_name="scoring")
    must_weight_percent = models.PositiveSmallIntegerField()
    nice_weight_percent = models.PositiveSmallIntegerField()
    recommendation_threshold = models.PositiveSmallIntegerField()
    top_n = models.PositiveIntegerField()
    cap_on_missing_must_have = models.BooleanField(default=False)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        constraints = [
            models.CheckConstraint(
                condition=Q(must_weight_percent__lte=100, nice_weight_percent__lte=100)
                & Q(must_weight_percent=100 - models.F("nice_weight_percent")),
                name="scoring_weights_total_100",
            ),
            models.CheckConstraint(
                condition=Q(recommendation_threshold__lte=100),
                name="scoring_threshold_is_a_percent",
            ),
            models.CheckConstraint(condition=Q(top_n__gte=1), name="scoring_top_n_is_positive"),
        ]


class ProjectFactorSettings(CompanyOwnedModel):
    """Which extra scoring factors a project uses and how much each counts, plus what the job
    expects (the three optional fields the experience, education and seniority factors compare a
    CV with). A project with no row has every factor switched off. Checked in
    `factor_settings.py`; `factors` holds `{factor: {"enabled": bool, "weight": 0-100}}`."""

    project = models.OneToOneField(
        Project, on_delete=models.PROTECT, related_name="factor_settings"
    )
    required_years = models.PositiveSmallIntegerField(null=True)
    required_education = models.CharField(max_length=20, null=True)
    seniority = models.CharField(max_length=20, null=True)
    factors = models.JSONField(default=dict)
    updated_at = models.DateTimeField(auto_now=True)


class CompanyScoringDefaults(CompanyOwnedModel):
    """What a company's new projects start with: the scoring numbers and which extra factors are
    on. They are copied into a project when it is created and never read again, so changing them
    leaves every existing project as it is. A company with no row starts new projects from the
    platform's values. Checked in `company_defaults.py`."""

    must_weight_percent = models.PositiveSmallIntegerField()
    nice_weight_percent = models.PositiveSmallIntegerField()
    recommendation_threshold = models.PositiveSmallIntegerField()
    top_n = models.PositiveIntegerField()
    cap_on_missing_must_have = models.BooleanField(default=False)
    factors = models.JSONField(default=dict)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["company"], name="one_scoring_defaults_per_company"),
            models.CheckConstraint(
                condition=Q(must_weight_percent__lte=100, nice_weight_percent__lte=100)
                & Q(must_weight_percent=100 - models.F("nice_weight_percent")),
                name="company_defaults_weights_total_100",
            ),
            models.CheckConstraint(
                condition=Q(recommendation_threshold__lte=100),
                name="company_defaults_threshold_is_a_percent",
            ),
            models.CheckConstraint(
                condition=Q(top_n__gte=1), name="company_defaults_top_n_is_positive"
            ),
        ]


class ProjectNotice(CompanyOwnedModel):
    """What one person asked to be emailed about one project: scoring finishing, or a Grade A
    candidate arriving. Each person chooses for themselves."""

    project = models.ForeignKey(Project, on_delete=models.PROTECT, related_name="notices")
    user = models.ForeignKey("companies.CompanyUser", on_delete=models.CASCADE, related_name="+")
    scoring_finished = models.BooleanField(default=False)
    grade_a = models.BooleanField(default=False)

    class Meta:
        constraints = [models.UniqueConstraint(fields=["project", "user"], name="one_notice_each")]


class ProjectMember(CompanyOwnedModel):
    """A member allowed to open a restricted project (owners always can)."""

    project = models.ForeignKey(Project, on_delete=models.PROTECT, related_name="allowed")
    user = models.ForeignKey("companies.CompanyUser", on_delete=models.CASCADE, related_name="+")

    class Meta:
        constraints = [models.UniqueConstraint(fields=["project", "user"], name="one_access_each")]
