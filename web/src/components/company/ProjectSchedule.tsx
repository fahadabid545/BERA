"use client";

import { useEffect, useState } from "react";

import { Button, Dialog, Input } from "@/components/ui";
import { getJson, putJson, type ApiError } from "@/lib/api";

type Schedule = { closes_on: string | null; keep_cvs_days: number | null };
type Answer = Schedule & Record<string, unknown>;

const fieldsOf = ({ closes_on, keep_cvs_days }: Answer): Schedule => ({ closes_on, keep_cvs_days });

/** When the project stops taking CVs and how long its CVs are kept. One Save for the section. */
export function ProjectSchedule({ projectId, readOnly }: { projectId: string; readOnly: boolean }) {
  const url = `/api/company/projects/${projectId}/preferences/`;
  const [saved, setSaved] = useState<Schedule | null>(null);
  const [draft, setDraft] = useState<Schedule | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [done, setDone] = useState(false);

  useEffect(() => {
    void getJson<Answer>(url).then((result) => {
      if (!result.ok) return setError(result.error);
      setSaved(fieldsOf(result.data));
      setDraft(fieldsOf(result.data));
    });
  }, [url]);

  async function save() {
    if (!draft) return;
    setError(null);
    const result = await putJson<Answer>(url, draft);
    if (!result.ok) return setError(result.error);
    setSaved(fieldsOf(result.data));
    setDraft(fieldsOf(result.data));
    setDone(true);
  }

  if (!draft || !saved) {
    return error ? (
      <p className="ui-error" role="alert">
        {error.message}
      </p>
    ) : null;
  }
  const changed = JSON.stringify(draft) !== JSON.stringify(saved);
  return (
    <section className="page-form" aria-labelledby="project-schedule">
      <h2 id="project-schedule">Schedule</h2>
      <Input
        label="Close date"
        type="date"
        value={draft.closes_on ?? ""}
        readOnly={readOnly}
        error={error?.fields?.closes_on}
        onChange={(event) => setDraft({ ...draft, closes_on: event.target.value || null })}
      />
      <Input
        label="Delete CVs after (days)"
        type="number"
        inputMode="numeric"
        min={1}
        value={draft.keep_cvs_days ?? ""}
        readOnly={readOnly}
        error={error?.fields?.keep_cvs_days}
        onChange={(event) =>
          setDraft({
            ...draft,
            keep_cvs_days: event.target.value === "" ? null : Number(event.target.value),
          })
        }
      />
      {error && !error.fields && (
        <p className="ui-error" role="alert">
          {error.message}
        </p>
      )}
      {!readOnly && (
        <div className="page-actions">
          <Button disabled={!changed} onClick={() => void save()}>
            Save schedule
          </Button>
        </div>
      )}
      <Dialog open={done} onOpenChange={setDone} title="Schedule saved" />
    </section>
  );
}
