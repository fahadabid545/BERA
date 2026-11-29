import { SignOutEverywhere } from "@/components/company/SignOutEverywhere";
import { TwoStepSettings } from "@/components/company/TwoStepSettings";
import { Card } from "@/components/ui";

export default function SecurityPage() {
  return (
    <div className="settings-grid">
      <Card aria-label="Two-step verification">
        <TwoStepSettings />
      </Card>
      <Card aria-label="Sessions">
        <h2>Sessions</h2>
        <SignOutEverywhere />
      </Card>
    </div>
  );
}
