"use client";

import { useEffect, useState } from "react";

import { Button, ButtonLink, Card, Dialog, Tag } from "@/components/ui";
import { getJson, postJson, type ApiError } from "@/lib/api";

import { ACCOUNT_LINKS } from "./links";
import type { Tint } from "./SceneTiles";

const OFFER_URL = "/api/plans/trial-offer/";
const REQUEST_URL = "/api/company/billing/trial/request/";
const AFTER_SIGN_UP = "/company/billing";

type Visitor = "signed_out" | "owner" | "other";
type RequestState = "pending" | "approved" | "declined" | null;

/** The free-trial card. It shows only while the admin panel has switched it on. A visitor with
 * no account is sent to sign up (and back to billing after logging in); a signed-in owner sends
 * the request, which an admin approves from the admin panel. */
export function TrialCard({ visitor, tint }: { visitor: Visitor; tint: Tint }) {
  const [on, setOn] = useState(false);
  const [state, setState] = useState<RequestState>(null);
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);

  useEffect(() => {
    void getJson<{ enabled: boolean }>(OFFER_URL).then((result) =>
      setOn(result.ok && result.data.enabled),
    );
  }, []);

  useEffect(() => {
    if (visitor !== "owner") return;
    void getJson<{ status: RequestState }>(REQUEST_URL).then((result) => {
      if (result.ok) setState(result.data.status);
    });
  }, [visitor]);

  async function request() {
    setSending(true);
    setError(null);
    const result = await postJson<{ status: RequestState }>(REQUEST_URL, {});
    setSending(false);
    if (!result.ok) return setError(result.error);
    setState(result.data.status);
    setSent(true);
  }

  // A trial already running (approved) or a role that cannot ask has nothing to show here.
  if (!on || visitor === "other" || state === "approved") return null;
  const signUpAddress = `${ACCOUNT_LINKS.signUp.href}?next=${encodeURIComponent(AFTER_SIGN_UP)}`;
  return (
    <>
      <Card className="plan-card plan-card--trial" data-tint={tint} aria-label="Free trial">
        <h2>Free trial</h2>
        {state === "pending" ? (
          <Tag variant="neutral">Request pending</Tag>
        ) : visitor === "signed_out" ? (
          <ButtonLink href={signUpAddress}>Request free trial</ButtonLink>
        ) : (
          <Button disabled={sending} onClick={() => void request()}>
            Request free trial
          </Button>
        )}
        {error && (
          <p className="ui-error" role="alert">
            {error.message}
          </p>
        )}
      </Card>
      <Dialog open={sent} onOpenChange={setSent} title="Request sent" />
    </>
  );
}
