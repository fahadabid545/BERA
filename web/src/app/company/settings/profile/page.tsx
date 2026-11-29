import { ChangeEmailForm } from "@/components/company/ChangeEmailForm";
import { ChangePasswordForm } from "@/components/company/ChangePasswordForm";
import { ProfileForm } from "@/components/company/ProfileForm";
import { SignOutEverywhere } from "@/components/company/SignOutEverywhere";
import { Card } from "@/components/ui";

export default function ProfilePage() {
  return (
    <div className="settings-grid">
      <Card aria-label="Personal details">
        <ProfileForm />
      </Card>
      <Card aria-labelledby="change-email">
        <h2 id="change-email">Change email</h2>
        <ChangeEmailForm />
      </Card>
      <Card aria-labelledby="change-password">
        <h2 id="change-password">Change password</h2>
        <ChangePasswordForm />
      </Card>
      <Card aria-label="Sessions">
        <h2>Sessions</h2>
        <SignOutEverywhere />
      </Card>
    </div>
  );
}
