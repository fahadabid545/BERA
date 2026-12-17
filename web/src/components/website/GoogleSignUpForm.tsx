"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";

import { Button, TextLink } from "@/components/ui";
import {
  AccountProfileFields,
  accountProfileValues,
} from "@/components/website/AccountProfileFields";
import { GOOGLE_BASE } from "@/components/website/GoogleButton";
import { ACCOUNT_LINKS } from "@/components/website/links";
import { postJson, type ApiError } from "@/lib/api";
import { GOOGLE_TICKET_KEY } from "@/lib/googleSignup";
import { pageAfterLogin } from "@/lib/redirect";

function savedTicket(): string | null {
  try {
    return sessionStorage.getItem(GOOGLE_TICKET_KEY);
  } catch {
    return null;
  }
}

/** Finishes a sign-up that Google started: the address is already confirmed, so the person
 * only says what kind of account they want. */
export function GoogleSignUpForm() {
  const router = useRouter();
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const ticket = savedTicket();
    if (!ticket) {
      return setError({
        code: "google_signup_expired",
        message: "This sign-up took too long. Please start again with Google.",
      });
    }
    setSending(true);
    setError(null);
    const result = await postJson<{ status: string }>(`${GOOGLE_BASE}signup/`, {
      ...accountProfileValues(new FormData(event.currentTarget)),
      ticket,
    });
    if (!result.ok) {
      setSending(false);
      return setError(result.error);
    }
    try {
      sessionStorage.removeItem(GOOGLE_TICKET_KEY);
    } catch {
      // Nothing to clear when storage is blocked.
    }
    router.push(pageAfterLogin(undefined));
  }

  const fields = error?.fields ?? {};
  const generalError = error && Object.keys(fields).length === 0 ? error.message : null;

  return (
    <form className="page-form" onSubmit={submit} noValidate>
      <AccountProfileFields errors={fields} />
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
  );
}
