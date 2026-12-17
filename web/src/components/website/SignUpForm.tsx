"use client";

import { useState, type FormEvent } from "react";

import { Button, ButtonLink, Dialog, Input, TextLink } from "@/components/ui";
import {
  AccountProfileFields,
  accountProfileValues,
} from "@/components/website/AccountProfileFields";
import { GoogleButton } from "@/components/website/GoogleButton";
import { NewPasswordFields } from "@/components/website/NewPasswordFields";
import { ACCOUNT_LINKS } from "@/components/website/links";
import { postJson, type ApiError } from "@/lib/api";
import { pageAfterLogin } from "@/lib/redirect";

export function SignUpForm({ next }: { next?: string | string[] }) {
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const [doneMessage, setDoneMessage] = useState<string | null>(null);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setSending(true);
    setError(null);
    const result = await postJson<{ message: string }>("/api/auth/company/signup/", {
      ...accountProfileValues(form),
      email: form.get("email"),
      password: form.get("password"),
    });
    setSending(false);
    if (result.ok) setDoneMessage(result.data.message);
    else setError(result.error);
  }

  // Someone who came to ask for a free trial returns to the page they wanted after logging in.
  const loginAddress = next
    ? `${ACCOUNT_LINKS.logIn.href}?next=${encodeURIComponent(pageAfterLogin(next))}`
    : ACCOUNT_LINKS.logIn.href;
  const fields = error?.fields ?? {};
  // A mistake that belongs to no field (such as "too many attempts") is shown above the button.
  const generalError = error && Object.keys(fields).length === 0 ? error.message : null;

  return (
    <>
      <form className="page-form" onSubmit={submit} noValidate>
        <AccountProfileFields errors={fields}>
          <Input
            label="Email"
            name="email"
            type="email"
            autoComplete="email"
            error={fields.email}
          />
          <NewPasswordFields
            passwordLabel="Password"
            passwordName="password"
            passwordError={fields.password}
          />
        </AccountProfileFields>
        {generalError && (
          <p className="ui-error" role="alert">
            {generalError}
          </p>
        )}
        <div className="page-actions">
          <Button type="submit" disabled={sending}>
            Create account
          </Button>
          <GoogleButton
            disabled={sending}
            onStarting={() => {
              setSending(true);
              setError(null);
            }}
            onFailed={(failure) => {
              setSending(false);
              setError(failure);
            }}
          />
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
        actions={<ButtonLink href={loginAddress}>Log in</ButtonLink>}
      />
    </>
  );
}
