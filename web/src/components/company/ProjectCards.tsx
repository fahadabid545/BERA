import Link from "next/link";
import type { CSSProperties } from "react";

import { Card, Tag, tintAt } from "@/components/ui";

import { STAGE_COLOURS } from "./dashboard/StageBar";
import { STAGES } from "./stages";

const PROJECTS_HREF = "/company/projects";

export type ProjectRow = {
  id: string;
  key: string;
  title: string;
  created_by: string;
  created_at: string;
  cv_count: number;
  cv_capacity: number;
  best_score: number | null;
  status: "active" | "archived";
  labels: string[];
  updated_at: string;
  stage_counts: Record<string, number>;
  top_candidate: { id: string; key: string; name: string; score: number; grade: string } | null;
};

const formatDate = (iso: string) =>
  new Date(iso).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });

const stageColour = (stage: string) => `var(--color-data-${STAGE_COLOURS[stage] ?? "grey"})`;

function CvCount({ row }: { row: ProjectRow }) {
  const hasLimit = row.cv_capacity > 0;
  const full = hasLimit && row.cv_count >= row.cv_capacity;
  return (
    <div className="project-card__cvs">
      <p className="project-card__cv-count">
        <b>{row.cv_count}</b>
        {hasLimit && <span>of {row.cv_capacity}</span>}
      </p>
      <span className="project-card__cv-caption">{full ? "CV limit reached" : "CVs uploaded"}</span>
      {hasLimit && (
        <span
          className="project-card__meter"
          role="meter"
          aria-label={`CVs in ${row.title}`}
          aria-valuemin={0}
          aria-valuemax={row.cv_capacity}
          aria-valuenow={Math.min(row.cv_count, row.cv_capacity)}
        >
          <span
            className="project-card__meter-fill"
            style={{ width: `${Math.min(100, (row.cv_count / row.cv_capacity) * 100)}%` }}
          />
        </span>
      )}
    </div>
  );
}

/** Every stage with its count, in words; shown over the card on hover and keyboard focus. */
function StageBreakdown({ row }: { row: ProjectRow }) {
  return (
    <ul className="project-card__breakdown" aria-label="Candidates by stage">
      {STAGES.map((stage) => {
        const count = row.stage_counts[stage.value] ?? 0;
        return (
          <li key={stage.value} data-empty={count === 0}>
            <span
              className="project-card__swatch"
              style={{ background: stageColour(stage.value) }}
            />
            {stage.label}
            <b>{count}</b>
          </li>
        );
      })}
    </ul>
  );
}

/** One project: who made it and when, how many CVs it holds, and where its candidates are. The
 * whole card opens the project; the rest of what we know about it lives inside. */
export function ProjectCard({ row, position }: { row: ProjectRow; position: number }) {
  const full = row.cv_capacity > 0 && row.cv_count >= row.cv_capacity;
  return (
    <Card
      className="project-card"
      data-tint={tintAt(position)}
      data-full={full}
      style={{ "--position": position } as CSSProperties}
      aria-label={row.title}
    >
      <div className="project-card__main">
        <span className="project-card__key">{row.key}</span>
        <h2 className="project-card__title">
          <Link className="project-card__link" href={`${PROJECTS_HREF}/${row.id}`}>
            {row.title}
          </Link>
        </h2>
        {row.status === "archived" && <Tag variant="neutral">Archived</Tag>}
        <p className="project-card__created">
          <span>
            Created by <b>{row.created_by}</b>
          </span>
          <span>{formatDate(row.created_at)}</span>
        </p>
      </div>
      <CvCount row={row} />
      <span className="project-card__arrow" aria-hidden="true">
        <svg
          viewBox="0 0 24 24"
          width="20"
          height="20"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.2"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M5 12h14M13 6l6 6-6 6" />
        </svg>
      </span>
      <StageBreakdown row={row} />
    </Card>
  );
}
