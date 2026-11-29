"use client";

import { useEffect, useState } from "react";

import { Button, Checkbox, Dialog } from "@/components/ui";
import { getJson, putJson, type ApiError } from "@/lib/api";

type Notices = { scoring_finished: boolean; grade_a: boolean };

/** The emails the signed-in person gets about this project. Their own choice, not the team's. */
export function ProjectNotices({ projectId }: { projectId: string }) {
  const url = `/api/company/projects/${projectId}/notices/`;
  const [saved, setSaved] = useState<Notices | null>(null);
  const [draft, setDraft] = useState<Notices | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [done, setDone] = useState(false);

  useEffect(() => {
    void getJson<Notices>(url).then((result) => {
      if (!result.ok) return setError(result.error);
      setSaved(result.data);
      setDraft(result.data);
    });
  }, [url]);

  async function save() {
    if (!draft) return;
    setError(null);
    const result = await putJson<Notices>(url, draft);
    if (!result.ok) return setError(result.error);
    setSaved(result.data);
    setDraft(result.data);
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
    <section className="page-form" aria-labelledby="project-notices">
      <h2 id="project-notices">Notify me</h2>
      <Checkbox
        label="Email me when scoring finishes"
        checked={draft.scoring_finished}
        onChange={(event) => setDraft({ ...draft, scoring_finished: event.target.checked })}
      />
      <Checkbox
        label="Email me when a Grade A candidate arrives"
        checked={draft.grade_a}
        onChange={(event) => setDraft({ ...draft, grade_a: event.target.checked })}
      />
      {error && (
        <p className="ui-error" role="alert">
          {error.message}
        </p>
      )}
      <div className="page-actions">
        <Button disabled={!changed} onClick={() => void save()}>
          Save notifications
        </Button>
      </div>
      <Dialog open={done} onOpenChange={setDone} title="Notifications saved" />
    </section>
  );
}
