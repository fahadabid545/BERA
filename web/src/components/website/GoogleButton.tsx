"use client";

import { useEffect, useState } from "react";

import { Button } from "@/components/ui";
import { getJson, postJson, type ApiError } from "@/lib/api";
import { navigateTo } from "@/lib/navigation";

export const GOOGLE_BASE = "/api/auth/company/google/";

/** Sends the visitor to Google. It shows only when the server has the Google keys. */
export function GoogleButton({
  disabled,
  onStarting,
  onFailed,
}: {
  disabled: boolean;
  onStarting: () => void;
  onFailed: (error: ApiError) => void;
}) {
  const [on, setOn] = useState(false);

  useEffect(() => {
    void getJson<{ enabled: boolean }>(`${GOOGLE_BASE}status/`).then((result) =>
      setOn(result.ok && result.data.enabled),
    );
  }, []);

  async function start() {
    onStarting();
    const result = await postJson<{ url: string }>(`${GOOGLE_BASE}start/`, {});
    if (result.ok) return navigateTo(result.data.url);
    onFailed(result.error);
  }

  if (!on) return null;
  return (
    <Button type="button" variant="secondary" disabled={disabled} onClick={start}>
      Continue with Google
    </Button>
  );
}
