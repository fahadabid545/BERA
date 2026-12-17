import { AuthCard } from "@/components/website/AuthCard";
import { SignUpForm } from "@/components/website/SignUpForm";
import { pageMetadata } from "@/lib/seo";

type Props = { searchParams: Promise<{ next?: string | string[] }> };

export async function generateMetadata() {
  return pageMetadata("signup");
}

export default async function SignUpPage({ searchParams }: Props) {
  const { next } = await searchParams;
  return (
    <AuthCard title="Sign up" tint="lilac">
      <SignUpForm next={next} />
    </AuthCard>
  );
}
