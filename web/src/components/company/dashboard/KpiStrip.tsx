import { KpiCard } from "./KpiCard";
import type { DashboardData } from "./types";

type Kpis = DashboardData["kpis"];

/** The four figures that open the overview. Screened and shortlisted show their change against the
 * period before; the other two are as of now, so they have nothing to compare. */
export function KpiStrip({
  kpis,
  period,
  onOpen,
}: {
  kpis: Kpis;
  period: string;
  onOpen: (key: keyof Kpis) => void;
}) {
  return (
    <div className="dashboard__kpis">
      <KpiCard
        label="Active projects"
        colour="violet"
        period="now"
        card={kpis.active_projects}
        onOpen={() => onOpen("active_projects")}
      />
      <KpiCard
        label="CVs screened"
        colour="blue"
        period={period}
        card={kpis.screened}
        onOpen={() => onOpen("screened")}
      />
      <KpiCard
        label="Awaiting review"
        colour="amber"
        period="now"
        card={kpis.awaiting_review}
        onOpen={() => onOpen("awaiting_review")}
      />
      <KpiCard
        label="Shortlisted"
        colour="teal"
        period={period}
        card={kpis.shortlisted}
        onOpen={() => onOpen("shortlisted")}
      />
    </div>
  );
}
