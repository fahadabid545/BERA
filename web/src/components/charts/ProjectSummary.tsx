import { formatShortDate } from "@/lib/formatShortDate";

export type ProjectSummaryData = {
  status: "active" | "archived";
  created_by: string;
  created_at: string;
  cv_count: number;
  cv_capacity: number;
  best_score: number | null;
  stage_counts: Record<string, number>;
};

/** The project's own figures in one row: the same ones its card shows, plus the best score. */
export function ProjectSummary({ summary }: { summary: ProjectSummaryData }) {
  const cvs =
    summary.cv_capacity > 0
      ? `${summary.cv_count} of ${summary.cv_capacity}`
      : String(summary.cv_count);
  const facts: [string, string][] = [
    ["Best score", summary.best_score === null ? "None" : String(summary.best_score)],
    ["CVs uploaded", cvs],
    ["New", String(summary.stage_counts.new ?? 0)],
    ["Shortlisted", String(summary.stage_counts.shortlisted ?? 0)],
    ["Created by", summary.created_by],
    ["Created on", formatShortDate(summary.created_at)],
  ];
  return (
    <dl className="project-summary" aria-label="Project summary">
      {facts.map(([label, value]) => (
        <div key={label} className="project-summary__item">
          <dt>{label}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}
