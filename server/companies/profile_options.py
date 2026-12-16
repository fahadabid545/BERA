"""The choices a new account picks at sign-up, kept in one place so the form, the checks and the
admin counts agree. Business and personal accounts are the same kind of account (same panel,
same features, can invite people); the type is only recorded so the platform can count each."""

BUSINESS = "business"
PERSONAL = "personal"
ACCOUNT_TYPES = [BUSINESS, PERSONAL]

COMPANY_SIZES = ["1-10", "11-50", "51-200", "201-1000", "1000+"]

INDUSTRIES = [
    "technology",
    "finance",
    "healthcare",
    "education",
    "retail",
    "manufacturing",
    "staffing_agency",
    "other",
]

MONTHLY_CV_ESTIMATES = ["under_100", "100-500", "500-2000", "over_2000"]

HEARD_FROM = ["search", "social_media", "friend_or_colleague", "event", "other"]
