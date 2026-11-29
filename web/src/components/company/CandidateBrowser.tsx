"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";

import { Button, ButtonLink, Dialog, SegmentedControl } from "@/components/ui";
import { postJson, type ApiError } from "@/lib/api";

import {
  CandidateFilters,
  FILTER_KEYS,
  type Filters,
  type RequirementChoice,
} from "./CandidateFilters";
import { CandidateBoard } from "./CandidateBoard";
import { CandidateList } from "./CandidateList";
import { DownloadMenu } from "./DownloadMenu";
import { packagePage, requestPackage } from "./downloads";
import { SharedReports } from "./SharedReports";

/** The Candidates tab: the buttons and the ranked list. The filters live in the address, so a
 * link or a return visit shows the same result. */
export function CandidateBrowser({ projectId }: { projectId: string }) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [requirements, setRequirements] = useState<RequirementChoice[]>([]);
  const [selecting, setSelecting] = useState(false);
  const [hasRows, setHasRows] = useState(false);
  const [downloadError, setDownloadError] = useState<ApiError | null>(null);
  const [comparisonError, setComparisonError] = useState<ApiError | null>(null);
  const [addedToComparison, setAddedToComparison] = useState(false);

  const view = searchParams.get("view") === "board" ? "board" : "list";
  const filters: Filters = {};
  for (const key of FILTER_KEYS) {
    const value = searchParams.get(key);
    if (value) filters[key] = value;
  }

  function change(next: Filters, nextView = view) {
    const query = new URLSearchParams({
      ...next,
      ...(nextView === "board" && { view: nextView }),
    }).toString();
    router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false });
  }

  async function downloadSelected(candidates: string[]) {
    const result = await requestPackage(projectId, { candidates });
    if (result.ok) router.push(packagePage(result.data.id));
    else setDownloadError(result.error);
  }

  async function addToComparison(candidates: string[]) {
    setComparisonError(null);
    const result = await postJson(`/api/company/projects/${projectId}/comparison/`, {
      candidate_ids: candidates,
    });
    if (result.ok) setAddedToComparison(true);
    else setComparisonError(result.error);
  }

  const compareBase = `/company/projects/${projectId}/compare`;
  return (
    <div className="page-stack">
      <div className="toolbar">
        <CandidateFilters
          filters={filters}
          requirements={requirements}
          onApply={change}
          onClearAll={() => change({})}
        />
        <div className="toolbar__end">
          <SegmentedControl
            label="View"
            value={view}
            options={[
              { value: "list", label: "List" },
              { value: "board", label: "Board" },
            ]}
            onChange={(next) => {
              setSelecting(false);
              change(filters, next as "list" | "board");
            }}
          />
          {view === "list" && hasRows && !selecting && (
            <Button variant="secondary" onClick={() => setSelecting(true)}>
              Select
            </Button>
          )}
          <SharedReports projectId={projectId} />
          <DownloadMenu projectId={projectId} filters={filters} />
        </div>
      </div>
      {view === "board" ? (
        <CandidateBoard projectId={projectId} filters={filters} onRequirements={setRequirements} />
      ) : (
        <CandidateList
          projectId={projectId}
          filters={filters}
          onClearAll={() => change({})}
          selecting={selecting}
          onSelectingChange={setSelecting}
          onHasRows={setHasRows}
          onRequirements={setRequirements}
          onCompare={(ids) => router.push(`${compareBase}?ids=${ids.join(",")}`)}
          onDownload={(ids) => void downloadSelected(ids)}
          onAddToComparison={(ids) => void addToComparison(ids)}
        />
      )}
      <Dialog
        open={addedToComparison}
        onOpenChange={setAddedToComparison}
        title="Added to the comparison list"
        actions={<ButtonLink href={compareBase}>Open comparison</ButtonLink>}
      />
      {comparisonError && (
        <p className="ui-error" role="alert">
          {comparisonError.message}
        </p>
      )}
      {downloadError && (
        <p className="ui-error" role="alert">
          {downloadError.message}
        </p>
      )}
    </div>
  );
}
