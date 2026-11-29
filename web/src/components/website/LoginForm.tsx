"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";

import { Button, Input, TextLink } from "@/components/ui";
import { AuthenticatorSetup } from "@/components/website/AuthenticatorSetup";
import { ACCOUNT_LINKS } from "@/components/website/links";
import { ResendVerificationButton } from "@/components/website/ResendVerificationButton";
import { TwoStepLogin } from "@/components/website/TwoStepLogin";
import { getJson, postJson, type ApiError } from "@/lib/api";
import { navigateTo } from "@/lib/navigation";
import { pageAfterLogin } from "@/lib/redirect";

const EMAIL_NOT_VERIFIED = "email_not_verified";
const SETUP_BASE = "/api/auth/company/login/two-step/setup/";

type LoginReply =
  { status: "ok" } | { status: "two_step_required" | "two_step_setup_required"; challenge: string };
/** Where the login is when the password alone did not finish it. */
type Pending = { step: "code" | "setup"; challenge: string };

const GOOGLE_BASE = "/api/auth/company/google/";

/** What Google's redirect brought back, finished on the server like a password login. */
export type GoogleReturn = { code: string; state: string };

export function LoginForm({ next, google }: { next?: string | string[]; google?: GoogleReturn }) {
  const router = useRouter();
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const [typedEmail, setTypedEmail] = useState("");
  const [pending, setPending] = useState<Pending | null>(null);
  const [googleOn, setGoogleOn] = useState(false);
  const signedIn = () => router.push(pageAfterLogin(next));

  function continueWith(result: Awaited<ReturnType<typeof postJson<LoginReply>>>) {
    if (result.ok && result.data.status === "ok") return signedIn();
    setSending(false);
    if (!result.ok) return setError(result.error);
    if (result.data.status === "two_step_required") {
      setPending({ step: "code", challenge: result.data.challenge });
    } else if (result.data.status === "two_step_setup_required") {
      setPending({ step: "setup", challenge: result.data.challenge });
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const email = String(form.get("email") ?? "");
    setSending(true);
    setError(null);
    setTypedEmail(email);
    continueWith(
      await postJson<LoginReply>("/api/auth/company/login/", {
        email,
        password: form.get("password"),
      }),
    );
  }

  // Back from Google: hand the code to the server once.
  useEffect(() => {
    if (!google) return;
    setSending(true);
    void postJson<LoginReply>(GOOGLE_BASE, google).then(continueWith);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [google?.code, google?.state]);

  // The button shows only when the server has the keys.
  useEffect(() => {
    void getJson<{ enabled: boolean }>(`${GOOGLE_BASE}status/`).then((result) =>
      setGoogleOn(result.ok && result.data.enabled),
    );
  }, []);

  async function startGoogle() {
    setSending(true);
    setError(null);
    const result = await postJson<{ url: string }>(`${GOOGLE_BASE}start/`, {});
    if (result.ok) return navigateTo(result.data.url);
    setSending(false);
    setError(result.error);
  }

  if (pending?.step === "code") {
    return (
      <TwoStepLogin
        challenge={pending.challenge}
        onSignedIn={signedIn}
        onStartOver={() => setPending(null)}
      />
    );
  }
  if (pending?.step === "setup") {
    const { challenge } = pending;
    return (
      <AuthenticatorSetup
        begin={() => postJson(SETUP_BASE, { challenge })}
        confirm={(code) => postJson(`${SETUP_BASE}confirm/`, { challenge, code })}
        onFinished={signedIn}
      />
    );
  }

  const fields = error?.fields ?? {};
  const generalError = error && Object.keys(fields).length === 0 ? error.message : null;

  return (
    <form className="page-form" onSubmit={submit} noValidate>
      <Input label="Email" name="email" type="email" autoComplete="email" error={fields.email} />
      <Input
        label="Password"
        name="password"
        type="password"
        autoComplete="current-password"
        error={fields.password}
      />
      {generalError && (
        <p className="ui-error" role="alert">
          {generalError}
        </p>
      )}
      {error?.code === EMAIL_NOT_VERIFIED && <ResendVerificationButton email={typedEmail} />}
      <div className="page-actions">
        <Button type="submit" disabled={sending}>
          Log in
        </Button>
        {googleOn && (
          <Button type="button" variant="secondary" disabled={sending} onClick={startGoogle}>
            Continue with Google
          </Button>
        )}
      </div>
      <div className="page-links">
        <TextLink href={ACCOUNT_LINKS.forgotPassword.href}>Forgot password?</TextLink>
        <TextLink href={ACCOUNT_LINKS.resendVerification.href}>
          {ACCOUNT_LINKS.resendVerification.label}
        </TextLink>
        <TextLink href={ACCOUNT_LINKS.signUp.href}>Create an account</TextLink>
      </div>
    </form>
  );
}
