import type { Metadata } from "next";

import { AuthCard } from "@/components/website/AuthCard";
import { LoginForm } from "@/components/website/LoginForm";
import { tokenLinkPage } from "@/lib/seo";

type Props = { searchParams: Promise<{ code?: string; state?: string }> };

// Google's redirect lands here; the address carries a one-time code, so it is never indexed.
export const metadata: Metadata = tokenLinkPage;

export default async function GoogleReturnPage({ searchParams }: Props) {
  const { code, state } = await searchParams;
  return (
    <AuthCard title="Log in" tint="lime">
      <LoginForm google={code && state ? { code, state } : undefined} />
    </AuthCard>
  );
}
