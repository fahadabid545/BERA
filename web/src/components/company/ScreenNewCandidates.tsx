"use client";

import { useCallback, useEffect, useState } from "react";

import { CostEstimate, type Estimate } from "@/components/company/CostEstimate";
import { CVS_HELD_EVENT } from "@/components/company/CvProcessing";
import { CvUpload } from "@/components/company/CvUpload";
import { Button, Dialog } from "@/components/ui";
import { getJson, postJson, type ApiError } from "@/lib/api";

/** Screens new candidates: upload more CVs and release the ones held for confirmation, from one
 * popup. Nothing is processed before the person has seen the count, cost and limits. */
export function ScreenNewCandidates({ projectId }: { projectId: string }) {
  const url = `/api/company/projects/${projectId}/cvs/estimate/`;
  const [open, setOpen] = useState(false);
  const [estimate, setEstimate] = useState<Estimate | null>(null);
  const [loadError, setLoadError] = useState<ApiError | null>(null);
  const [confirmError, setConfirmError] = useState<ApiError | null>(null);
  const [started, setStarted] = useState(false);

  const load = useCallback(async () => {
    const result = await getJson<Estimate>(url);
    if (result.ok) {
      setEstimate(result.data);
      setLoadError(null);
    } else setLoadError(result.error);
  }, [url]);

  useEffect(() => {
    if (!open) return;
    void load();
    // The upload area says so when files were added and are now held for confirmation.
    window.addEventListener(CVS_HELD_EVENT, load);
    return () => window.removeEventListener(CVS_HELD_EVENT, load);
  }, [open, load]);

  // The popup closes when the person agrees, so a refusal is shown on the page behind it.
  async function confirm() {
    setConfirmError(null);
    const result = await postJson<{ confirmed: number }>(url, {});
    if (result.ok) setStarted(true);
    else setConfirmError(result.error);
  }

  const canProcess = estimate !== null && estimate.cvs > 0 && !estimate.blocked;
  return (
    <>
      <Button variant="secondary" onClick={() => setOpen(true)}>
        Screen new candidates
      </Button>
      <Dialog
        open={open}
        onOpenChange={setOpen}
        title="Screen new candidates"
        confirmLabel={canProcess ? "Process CVs" : undefined}
        onConfirm={() => void confirm()}
      >
        <CvUpload projectId={projectId} />
        {estimate && estimate.cvs > 0 && <CostEstimate estimate={estimate} />}
        {estimate && estimate.cvs === 0 && <p role="status">No CVs are waiting to be screened.</p>}
        {loadError && (
          <p className="ui-error" role="alert">
            {loadError.message}
          </p>
        )}
      </Dialog>
      {confirmError && (
        <p className="ui-error" role="alert">
          {confirmError.message}
        </p>
      )}
      <Dialog open={started} onOpenChange={setStarted} title="Screening started" />
    </>
  );
}
