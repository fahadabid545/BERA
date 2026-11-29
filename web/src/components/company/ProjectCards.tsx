import { ButtonLink, Card, ScoreBadge, Tag, tintAt } from "@/components/ui";
import type { ProjectCardStyle } from "@/lib/projectCardStyle";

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

const cvsText = (row: ProjectRow) =>
  row.cv_capacity > 0 ? `${row.cv_count} of ${row.cv_capacity}` : String(row.cv_count);

function Head({ row, showKey }: { row: ProjectRow; showKey: boolean }) {
  return (
    <div className="project-card__head">
      <div>
        {showKey && <span className="project-card__key">{row.key}</span>}
        <h2 className="project-card__title">{row.title}</h2>
      </div>
      {row.status === "archived" && <Tag variant="neutral">Archived</Tag>}
    </div>
  );
}

function Labels({ labels }: { labels: string[] }) {
  if (labels.length === 0) return null;
  return (
    <ul className="project-card__labels" aria-label="Labels">
      {labels.map((label) => (
        <li key={label}>
          <Tag variant="neutral">{label}</Tag>
        </li>
      ))}
    </ul>
  );
}

function Actions({ row }: { row: ProjectRow }) {
  return (
    <div className="project-card__actions">
      <ButtonLink variant="secondary" href={`${PROJECTS_HREF}/${row.id}`}>
        View more
      </ButtonLink>
      <ButtonLink variant="secondary" href={`${PROJECTS_HREF}/${row.id}/compare`}>
        Compare
      </ButtonLink>
    </div>
  );
}

function CvUsage({ row }: { row: ProjectRow }) {
  if (row.cv_capacity <= 0) return null;
  return (
    <span
      className="usage-bar project-card__bar"
      role="meter"
      aria-label={`CVs in ${row.title}`}
      aria-valuemin={0}
      aria-valuemax={row.cv_capacity}
      aria-valuenow={Math.min(row.cv_count, row.cv_capacity)}
    >
      <span
        className="usage-bar__fill"
        style={{ width: `${Math.min(100, (row.cv_count / row.cv_capacity) * 100)}%` }}
      />
    </span>
  );
}

function Full({ row }: { row: ProjectRow }) {
  return row.cv_capacity > 0 && row.cv_count >= row.cv_capacity ? (
    <Tag variant="danger">Full</Tag>
  ) : null;
}

/** Key, tint and the number of candidates at each stage, like a ticket on a board. */
function TicketCard({ row, position }: { row: ProjectRow; position: number }) {
  const stages = STAGES.filter((stage) => (row.stage_counts[stage.value] ?? 0) > 0);
  return (
    <Card className="ui-card project-card" data-tint={tintAt(position)} aria-label={row.title}>
      <Head row={row} showKey />
      <Labels labels={row.labels} />
      {stages.length > 0 && (
        <ul className="project-card__stages" aria-label="Candidates by stage">
          {stages.map((stage) => (
            <li key={stage.value}>
              {stage.label} <b>{row.stage_counts[stage.value]}</b>
            </li>
          ))}
        </ul>
      )}
      <dl className="project-card__facts">
        <dt>Created by</dt>
        <dd>{row.created_by}</dd>
        <dt>Created on</dt>
        <dd>{formatDate(row.created_at)}</dd>
        <dt>CVs</dt>
        <dd>
          {cvsText(row)}
          <Full row={row} />
        </dd>
        <dt>Best score</dt>
        <dd>{row.best_score === null ? "None" : row.best_score}</dd>
      </dl>
      <CvUsage row={row} />
      <Actions row={row} />
    </Card>
  );
}

/** A plain card that leads with the best candidate of the project. */
function SpotlightCard({ row }: { row: ProjectRow }) {
  const top = row.top_candidate;
  return (
    <Card className="ui-card project-card project-card--spotlight" aria-label={row.title}>
      <Head row={row} showKey={false} />
      <Labels labels={row.labels} />
      {top ? (
        <div className="project-card__spotlight" aria-label="Best candidate">
          <div>
            <span className="project-card__key">{top.key}</span>
            <div className="project-card__person">{top.name || "Unnamed candidate"}</div>
          </div>
          <ScoreBadge score={top.score} grade={top.grade} large />
        </div>
      ) : (
        <div className="project-card__spotlight project-card__spotlight--empty">
          No scored candidates
        </div>
      )}
      <dl className="project-card__facts">
        <dt>CVs</dt>
        <dd>
          {cvsText(row)}
          <Full row={row} />
        </dd>
        <dt>Created on</dt>
        <dd>{formatDate(row.created_at)}</dd>
      </dl>
      <Actions row={row} />
    </Card>
  );
}

/** The projects as a pipeline: one bar of where the candidates are, with the CV count. */
function PipelineCard({ row, position }: { row: ProjectRow; position: number }) {
  const stages = STAGES.filter((stage) => (row.stage_counts[stage.value] ?? 0) > 0);
  return (
    <Card className="ui-card project-card" data-tint={tintAt(position)} aria-label={row.title}>
      <Head row={row} showKey={false} />
      <Labels labels={row.labels} />
      <div className="project-card__cvs">
        <b>{row.cv_count}</b>
        <span>{row.cv_count === 1 ? "CV" : "CVs"}</span>
        <Full row={row} />
        <span className="project-card__best">
          Best score <b>{row.best_score === null ? "None" : row.best_score}</b>
        </span>
      </div>
      <div className="stage-bar__track" role="img" aria-label="Candidates by stage">
        {stages.map((stage) => (
          <span
            key={stage.value}
            className="stage-bar__segment"
            style={{
              flexGrow: row.stage_counts[stage.value],
              background: `var(--color-data-${STAGE_COLOURS[stage.value] ?? "grey"})`,
            }}
          />
        ))}
        {stages.length === 0 && <span className="stage-bar__segment stage-bar__segment--empty" />}
      </div>
      <ul className="project-card__stages" aria-label="Candidates by stage">
        {stages.map((stage) => (
          <li key={stage.value}>
            {stage.label} <b>{row.stage_counts[stage.value]}</b>
          </li>
        ))}
      </ul>
      <Actions row={row} />
    </Card>
  );
}

export function ProjectCard({
  row,
  position,
  cardStyle,
}: {
  row: ProjectRow;
  position: number;
  cardStyle: ProjectCardStyle;
}) {
  if (cardStyle === "spotlight") return <SpotlightCard row={row} />;
  if (cardStyle === "pipeline") return <PipelineCard row={row} position={position} />;
  return <TicketCard row={row} position={position} />;
}
