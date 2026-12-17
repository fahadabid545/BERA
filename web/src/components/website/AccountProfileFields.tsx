"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";

import { Checkbox, Input, SegmentedControl, Select, TextLink } from "@/components/ui";
import { FOOTER_LINKS } from "@/components/website/links";
import { getJson } from "@/lib/api";
import { isCountryCode, OTHER_COUNTRY, useCountryOptions } from "@/lib/countries";

const ACCOUNT_TYPES = [
  { value: "business", label: "Business" },
  { value: "personal", label: "Personal" },
];
const NOT_SAID = { value: "", label: "Choose" };
const INDUSTRIES = [
  NOT_SAID,
  { value: "technology", label: "Technology" },
  { value: "finance", label: "Finance" },
  { value: "healthcare", label: "Healthcare" },
  { value: "education", label: "Education" },
  { value: "retail", label: "Retail" },
  { value: "manufacturing", label: "Manufacturing" },
  { value: "staffing_agency", label: "Staffing agency" },
  { value: "other", label: "Other" },
];
const COMPANY_SIZES = [
  NOT_SAID,
  ...["1-10", "11-50", "51-200", "201-1000", "1000+"].map((size) => ({ value: size, label: size })),
];
const MONTHLY_CV_ESTIMATES = [
  NOT_SAID,
  { value: "under_100", label: "Under 100" },
  { value: "100-500", label: "100 to 500" },
  { value: "500-2000", label: "500 to 2,000" },
  { value: "over_2000", label: "Over 2,000" },
];
const HEARD_FROM = [
  NOT_SAID,
  { value: "search", label: "Search" },
  { value: "social_media", label: "Social media" },
  { value: "friend_or_colleague", label: "Friend or colleague" },
  { value: "event", label: "Event" },
  { value: "other", label: "Other" },
];

const TERMS_LINK = FOOTER_LINKS.find((link) => link.label === "Terms")!;
const PRIVACY_LINK = FOOTER_LINKS.find((link) => link.label === "Privacy")!;

const PROFILE_FIELDS = [
  "account_type",
  "company_name",
  "industry",
  "company_size",
  "website",
  "phone",
  "job_title",
  "monthly_cv_estimate",
  "heard_from",
  "name",
  "country",
] as const;

/** What the profile fields hold, ready to send; the same for a password or a Google sign-up. */
export function accountProfileValues(form: FormData) {
  const values: Record<string, unknown> = {};
  for (const field of PROFILE_FIELDS) values[field] = form.get(field) ?? "";
  values.accept_terms = form.get("accept_terms") === "on";
  return values;
}

/** The account type, details and terms every new account gives. `children` (the email and
 * password of a password sign-up) sit between the name and the country. */
export function AccountProfileFields({
  errors,
  children,
}: {
  errors: Record<string, string>;
  children?: ReactNode;
}) {
  const countries = useCountryOptions();
  const [accountType, setAccountType] = useState("business");
  const [country, setCountry] = useState(OTHER_COUNTRY);
  const chosenByVisitor = useRef(false);

  // Suggest the visitor's country, unless they have already chosen one themselves.
  useEffect(() => {
    getJson<{ country: string }>("/api/auth/company/signup/country/").then((result) => {
      if (result.ok && isCountryCode(result.data.country) && !chosenByVisitor.current) {
        setCountry(result.data.country);
      }
    });
  }, []);

  return (
    <>
      <SegmentedControl
        label="Account type"
        value={accountType}
        options={ACCOUNT_TYPES}
        onChange={setAccountType}
      />
      <input type="hidden" name="account_type" value={accountType} />
      {accountType === "business" && (
        <>
          <Input
            label="Company name"
            name="company_name"
            autoComplete="organization"
            error={errors.company_name}
          />
          <Select label="Industry" name="industry" options={INDUSTRIES} error={errors.industry} />
          <Select
            label="Company size"
            name="company_size"
            options={COMPANY_SIZES}
            error={errors.company_size}
          />
          <Input label="Website" name="website" autoComplete="url" error={errors.website} />
        </>
      )}
      <Input label="Your name" name="name" autoComplete="name" error={errors.name} />
      {children}
      <Select
        label="Country"
        name="country"
        options={countries}
        value={country}
        onChange={(event) => {
          chosenByVisitor.current = true;
          setCountry(event.target.value);
        }}
        error={errors.country}
      />
      <Input label="Phone" name="phone" type="tel" autoComplete="tel" error={errors.phone} />
      <Input
        label="Your role"
        name="job_title"
        autoComplete="organization-title"
        error={errors.job_title}
      />
      <Select
        label="CVs you review each month"
        name="monthly_cv_estimate"
        options={MONTHLY_CV_ESTIMATES}
        error={errors.monthly_cv_estimate}
      />
      <Select
        label="How did you hear about us"
        name="heard_from"
        options={HEARD_FROM}
        error={errors.heard_from}
      />
      <Checkbox
        name="accept_terms"
        label={
          <>
            I accept the <TextLink href={TERMS_LINK.href}>Terms</TextLink> and{" "}
            <TextLink href={PRIVACY_LINK.href}>Privacy Policy</TextLink>
          </>
        }
      />
      {errors.accept_terms && (
        <p className="ui-error" role="alert">
          {errors.accept_terms}
        </p>
      )}
    </>
  );
}
