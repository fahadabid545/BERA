"use client";

import { useEffect, useState } from "react";

import { Dialog, Tag } from "@/components/ui";
import { getJson } from "@/lib/api";
import { startLive } from "@/lib/live";

const USAGE_URL = "/api/company/usage/";

/** A plan may have no limit on a figure; the server then sends null. */
type Measure = { used: number; limit: number | null; left: number | null; warning: number | null };

export type FreeAccessSummary = {
  kind: "beta" | "permitted";
  ends_at: string | null;
  cvs_today?: { used: number; limit: number };
};

export type PlanAndUsage = {
  plan_name: string | null;
  free_access: FreeAccessSummary | null;
  state: string;
  period_start: string;
  period_end: string;
  cvs: Measure;
  estimated_cost: string;
  projects: { used: number; limit: number | null };
  refresh_seconds: number;
};

const STATE_WORDS: Record<string, string> = {
  no_plan: "No plan",
  active: "Active",
  past_due: "Past due",
  cancelled: "Cancelled",
  expired: "Expired",
  granted_free: "Free plan",
};

const formatDate = (iso: string) =>
  new Date(iso).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });

export const number = (value: number) => value.toLocaleString("en-US");
const NO_LIMIT = "no limit";

/** A limit in words: the number, or "no limit" for a plan that has none. */
export const limitWords = (limit: number | null) => (limit === null ? NO_LIMIT : number(limit));

/** The words of a warning: its own surface in the tag, never colour alone. */
function warningWords(label: string, warning: number | null) {
  if (warning === null) return null;
  return warning >= 100 ? `${label} limit reached` : `${label} ${warning}% used`;
}

function WarningTag({ label, warning }: { label: string; warning: number | null }) {
  const words = warningWords(label, warning);
  if (!words) return null;
  return <Tag variant={warning !== null && warning >= 100 ? "danger" : "warning"}>{words}</Tag>;
}

export function Bar({ measure, label }: { measure: Measure; label: string }) {
  const percent = measure.limit ? Math.min(100, (measure.used / measure.limit) * 100) : 0;
  return (
    <span
      className="usage-bar"
      role="meter"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={measure.limit ?? undefined}
      aria-valuenow={measure.limit === null ? measure.used : Math.min(measure.used, measure.limit)}
    >
      <span className="usage-bar__fill" style={{ width: `${percent}%` }} />
    </span>
  );
}

/** The company's plan and usage, re-read on the interval the server asks for. */
export function usePlanAndUsage() {
  const [summary, setSummary] = useState<PlanAndUsage | null>(null);
  useEffect(
    () =>
      startLive(
        () => getJson<PlanAndUsage>(USAGE_URL),
        (result) => {
          if (result.ok) setSummary(result.data);
        },
      ),
    [],
  );

  return summary;
}

/** The small meter in the top bar (owner only). Opens the details in a popup. */
export function UsageMeter() {
  const summary = usePlanAndUsage();
  if (!summary) return null;
  const worst = summary.cvs.warning ?? 0;
  return (
    <Dialog
      title="Plan and usage"
      trigger={
        <button type="button" className="usage-meter">
          <span className="usage-meter__text">
            CVs {number(summary.cvs.used)} / {limitWords(summary.cvs.limit)}
          </span>
          <Bar measure={summary.cvs} label="CVs used this period" />
          {summary.free_access?.kind === "beta" && summary.free_access.ends_at && (
            <span className="usage-meter__tag">
              <Tag variant="live">Beta until {formatDate(summary.free_access.ends_at)}</Tag>
            </span>
          )}
          {worst > 0 && (
            <span className="usage-meter__tag">
              <Tag variant={worst >= 100 ? "danger" : "warning"}>
                {worst >= 100 ? "Limit reached" : `${worst}% used`}
              </Tag>
            </span>
          )}
        </button>
      }
    >
      <dl className="usage-details">
        <dt>Plan</dt>
        <dd>
          {summary.plan_name ?? STATE_WORDS[summary.state]}
          {summary.plan_name && ` (${STATE_WORDS[summary.state] ?? summary.state})`}
        </dd>
        {summary.free_access?.kind === "beta" && summary.free_access.ends_at && (
          <>
            <dt>Beta access ends</dt>
            <dd>{formatDate(summary.free_access.ends_at)}</dd>
            <dt>CVs today</dt>
            <dd>
              {summary.free_access.cvs_today?.used} of {summary.free_access.cvs_today?.limit}
            </dd>
          </>
        )}
        <dt>This period</dt>
        <dd>
          {formatDate(summary.period_start)} to {formatDate(summary.period_end)}
        </dd>
        <dt>CVs used</dt>
        <dd>
          {number(summary.cvs.used)} of {limitWords(summary.cvs.limit)}
          {summary.cvs.left !== null && `, ${number(summary.cvs.left)} left`}{" "}
          <WarningTag label="CVs" warning={summary.cvs.warning} />
        </dd>
        <dt>Estimated AI cost</dt>
        <dd>${summary.estimated_cost}</dd>
        <dt>Projects used</dt>
        <dd>
          {number(summary.projects.used)} of {limitWords(summary.projects.limit)}
        </dd>
      </dl>
    </Dialog>
  );
}
