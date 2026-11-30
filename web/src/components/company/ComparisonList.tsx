"use client";

import { useCallback, useEffect, useState } from "react";

import { AddToComparison } from "@/components/company/AddToComparison";
import { ComparedView } from "@/components/company/comparison/SideBySide";
import type { SideBySideBody } from "@/components/company/comparison/types";
import { Button, Dialog } from "@/components/ui";
import { deleteJson, getJson, postJson, type ApiError, type ApiResult } from "@/lib/api";

type Listed = SideBySideBody & { customised: boolean };

/** The team's comparison list, side by side. Until someone changes it, it is the project's best
 * candidates; anyone on the team can add or remove candidates, and everyone sees the result. */
export function ComparisonList({ projectId }: { projectId: string }) {
  const url = `/api/company/projects/${projectId}/comparison/`;
  const [listed, setListed] = useState<Listed | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [resetting, setResetting] = useState(false);

  const show = useCallback((result: ApiResult<Listed>) => {
    if (result.ok) {
      setListed(result.data);
      setError(null);
    } else setError(result.error);
  }, []);

  useEffect(() => {
    let stopped = false;
    void getJson<Listed>(url).then((result) => {
      if (!stopped) show(result);
    });
    return () => {
      stopped = true;
    };
  }, [url, show]);

  if (!listed) {
    return error ? (
      <p className="ui-error" role="alert">
        {error.message}
      </p>
    ) : null;
  }
  return (
    <div className="page-stack">
      <div className="page-actions">
        <AddToComparison
          projectId={projectId}
          onList={listed.candidates.map((one) => one.id)}
          onAdd={async (candidateIds) =>
            show(await postJson<Listed>(url, { candidate_ids: candidateIds }))
          }
        />
        <Button
          variant="secondary"
          onClick={async () => show(await postJson<Listed>(url, { all: true }))}
        >
          Add all candidates
        </Button>
        {listed.customised && (
          <Button variant="secondary" onClick={() => setResetting(true)}>
            Reset to best candidates
          </Button>
        )}
      </div>
      <Dialog
        open={resetting}
        onOpenChange={setResetting}
        title="Reset to best candidates"
        confirmLabel="Reset"
        onConfirm={async () => show(await postJson<Listed>(`${url}reset/`, {}))}
      />
      {error && (
        <p className="ui-error" role="alert">
          {error.message}
        </p>
      )}
      {listed.candidates.length === 0 ? (
        <p role="status">No candidates on the comparison list.</p>
      ) : (
        <ComparedView
          projectId={projectId}
          shown={listed}
          onRemove={async (candidateId) => show(await deleteJson<Listed>(`${url}${candidateId}/`))}
        />
      )}
    </div>
  );
}
