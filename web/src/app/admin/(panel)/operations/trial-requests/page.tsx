import { AdminSettingsTable } from "@/components/admin/AdminSettingsTable";
import { AdminTrialRequests } from "@/components/admin/AdminTrialRequests";

export default function AdminTrialRequestsPage() {
  return (
    <div className="page-stack">
      <AdminSettingsTable page="trials" />
      <AdminTrialRequests />
    </div>
  );
}
