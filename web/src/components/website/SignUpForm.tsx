"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";

import {
  Button,
  ButtonLink,
  Checkbox,
  Dialog,
  Input,
  SegmentedControl,
  Select,
  TextLink,
} from "@/components/ui";
import { NewPasswordFields } from "@/components/website/NewPasswordFields";
import { ACCOUNT_LINKS, FOOTER_LINKS } from "@/components/website/links";
import { postJson, getJson, type ApiError } from "@/lib/api";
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

export function SignUpForm() {
  const countries = useCountryOptions();
  const [country, setCountry] = useState(OTHER_COUNTRY);
  const [accountType, setAccountType] = useState("business");
  const chosenByVisitor = useRef(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const [doneMessage, setDoneMessage] = useState<string | null>(null);

  // Suggest the visitor's country, unless they have already chosen one themselves.
  useEffect(() => {
    getJson<{ country: string }>("/api/auth/company/signup/country/").then((result) => {
      if (result.ok && isCountryCode(result.data.country) && !chosenByVisitor.current) {
        setCountry(result.data.country);
      }
    });
  }, []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setSending(true);
    setError(null);
    const result = await postJson<{ message: string }>("/api/auth/company/signup/", {
      account_type: accountType,
      company_name: form.get("company_name") ?? "",
      industry: form.get("industry") ?? "",
      company_size: form.get("company_size") ?? "",
      website: form.get("website") ?? "",
      phone: form.get("phone"),
      job_title: form.get("job_title"),
      monthly_cv_estimate: form.get("monthly_cv_estimate"),
      heard_from: form.get("heard_from"),
      name: form.get("name"),
      email: form.get("email"),
      password: form.get("password"),
      country,
      accept_terms: form.get("accept_terms") === "on",
    });
    setSending(false);
    if (result.ok) setDoneMessage(result.data.message);
    else setError(result.error);
  }

  const fields = error?.fields ?? {};
  // A mistake that belongs to no field (such as "too many attempts") is shown above the button.
  const generalError = error && Object.keys(fields).length === 0 ? error.message : null;

  return (
    <>
      <form className="page-form" onSubmit={submit} noValidate>
        <SegmentedControl
          label="Account type"
          value={accountType}
          options={ACCOUNT_TYPES}
          onChange={setAccountType}
        />
        {accountType === "business" && (
          <>
            <Input
              label="Company name"
              name="company_name"
              autoComplete="organization"
              error={fields.company_name}
            />
            <Select label="Industry" name="industry" options={INDUSTRIES} error={fields.industry} />
            <Select
              label="Company size"
              name="company_size"
              options={COMPANY_SIZES}
              error={fields.company_size}
            />
            <Input label="Website" name="website" autoComplete="url" error={fields.website} />
          </>
        )}
        <Input label="Your name" name="name" autoComplete="name" error={fields.name} />
        <Input label="Email" name="email" type="email" autoComplete="email" error={fields.email} />
        <NewPasswordFields
          passwordLabel="Password"
          passwordName="password"
          passwordError={fields.password}
        />
        <Select
          label="Country"
          name="country"
          options={countries}
          value={country}
          onChange={(event) => {
            chosenByVisitor.current = true;
            setCountry(event.target.value);
          }}
          error={fields.country}
        />
        <Input label="Phone" name="phone" type="tel" autoComplete="tel" error={fields.phone} />
        <Input
          label="Your role"
          name="job_title"
          autoComplete="organization-title"
          error={fields.job_title}
        />
        <Select
          label="CVs you review each month"
          name="monthly_cv_estimate"
          options={MONTHLY_CV_ESTIMATES}
          error={fields.monthly_cv_estimate}
        />
        <Select
          label="How did you hear about us"
          name="heard_from"
          options={HEARD_FROM}
          error={fields.heard_from}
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
        {fields.accept_terms && (
          <p className="ui-error" role="alert">
            {fields.accept_terms}
          </p>
        )}
        {generalError && (
          <p className="ui-error" role="alert">
            {generalError}
          </p>
        )}
        <div className="page-actions">
          <Button type="submit" disabled={sending}>
            Create account
          </Button>
        </div>
        <div className="page-links">
          <TextLink href={ACCOUNT_LINKS.logIn.href}>Already have an account? Log in</TextLink>
        </div>
      </form>
      <Dialog
        open={doneMessage !== null}
        onOpenChange={(open) => !open && setDoneMessage(null)}
        title="Check your email"
        description={doneMessage ?? undefined}
        actions={<ButtonLink href={ACCOUNT_LINKS.logIn.href}>Log in</ButtonLink>}
      />
    </>
  );
}
