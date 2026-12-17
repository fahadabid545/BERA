import type { Metadata } from "next";

import { AuthCard } from "@/components/website/AuthCard";
import { GoogleSignUpForm } from "@/components/website/GoogleSignUpForm";
import { tokenLinkPage } from "@/lib/seo";

// Only reached from Google's confirmation, so it is never indexed.
export const metadata: Metadata = tokenLinkPage;

export default function GoogleSignUpPage() {
  return (
    <AuthCard title="Sign up" tint="lilac">
      <GoogleSignUpForm />
    </AuthCard>
  );
}
