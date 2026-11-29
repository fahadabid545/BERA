"use client";

import { useSearchParams } from "next/navigation";

import { SegmentedControl } from "@/components/ui";
import { useTabParam } from "@/lib/useTabParam";

import { FILTER_KEYS } from "./CandidateFilters";
import { ComparisonList } from "./ComparisonList";
import { Matrix } from "./comparison/Matrix";
import { SideBySide } from "./comparison/SideBySide";

const SHOWN = ["list", "matrix"] as const;

/** Candidates compared: with `ids` in the address, those candidates side by side. Without, the
 * team's comparison list side by side, or the matrix of every candidate that passes the list's
 * filters against every requirement. */
export function CandidateComparison({ projectId }: { projectId: string }) {
  const searchParams = useSearchParams();
  const [shown, chooseShown] = useTabParam(SHOWN, "show");
  const ids = searchParams.get("ids");
  const filters = new URLSearchParams();
  for (const key of FILTER_KEYS) {
    const value = searchParams.get(key);
    if (value) filters.set(key, value);
  }
  return (
    <div className="page-stack">
      <h1>Compare candidates</h1>
      {ids ? (
        <SideBySide projectId={projectId} ids={ids} />
      ) : (
        <>
          <SegmentedControl
            label="Show"
            value={shown}
            options={[
              { value: "list", label: "Comparison list" },
              { value: "matrix", label: "All candidates" },
            ]}
            onChange={chooseShown}
          />
          {shown === "list" ? (
            <ComparisonList projectId={projectId} />
          ) : (
            <Matrix projectId={projectId} filterQuery={filters.toString()} />
          )}
        </>
      )}
    </div>
  );
}
