"use client";

import { useEffect, useState } from "react";

import { Button, Checkbox, Dialog, Input } from "@/components/ui";
import { getJson, type ApiError } from "@/lib/api";

type Candidate = {
  candidate_id: string | null;
  file_name: string;
  name: string;
  score: string | null;
};
type Page = { page: number; pages: number; rows: Candidate[] };

/** A popup to pick candidates for the comparison list: search by name, tick, add. Candidates
 * already on the list are shown ticked and cannot be ticked again. */
export function AddToComparison({
  projectId,
  onList,
  onAdd,
}: {
  projectId: string;
  /** Ids of the candidates already on the list. */
  onList: string[];
  onAdd: (candidateIds: string[]) => Promise<void>;
}) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [shown, setShown] = useState<Page | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [picked, setPicked] = useState<string[]>([]);

  useEffect(() => {
    if (!open) return;
    let stopped = false;
    const query = new URLSearchParams({ sort: "score", direction: "desc", page: String(page) });
    if (search.trim()) query.set("q", search.trim());
    void getJson<Page>(`/api/company/projects/${projectId}/candidates/?${query}`).then((result) => {
      if (stopped) return;
      if (result.ok) {
        setShown(result.data);
        setError(null);
      } else setError(result.error);
    });
    return () => {
      stopped = true;
    };
  }, [open, projectId, search, page]);

  const changeOpen = (next: boolean) => {
    setOpen(next);
    if (next) return;
    setSearch("");
    setPage(1);
    setPicked([]);
    setShown(null);
    setError(null);
  };
  const toggle = (id: string) =>
    setPicked((now) => (now.includes(id) ? now.filter((one) => one !== id) : [...now, id]));
  const rows = (shown?.rows ?? []).filter((row) => row.candidate_id);

  return (
    <Dialog
      open={open}
      onOpenChange={changeOpen}
      title="Add candidates"
      trigger={<Button variant="secondary">Add candidates</Button>}
      actions={
        <Button
          disabled={picked.length === 0}
          onClick={async () => {
            await onAdd(picked);
            changeOpen(false);
          }}
        >
          Add selected
        </Button>
      }
    >
      <div className="add-candidates">
        <Input
          label="Search candidates"
          type="search"
          value={search}
          onChange={(event) => {
            setSearch(event.target.value);
            setPage(1);
          }}
        />
        {error && (
          <p className="ui-error" role="alert">
            {error.message}
          </p>
        )}
        {shown && rows.length === 0 && !error && <p role="status">No candidates found.</p>}
        <ul className="add-candidates__list">
          {rows.map((row) => {
            const id = row.candidate_id as string;
            const already = onList.includes(id);
            return (
              <li key={id}>
                <Checkbox
                  label={`${row.name || row.file_name}${row.score ? `, ${row.score}` : ""}${already ? ", on the list" : ""}`}
                  checked={already || picked.includes(id)}
                  disabled={already}
                  onChange={() => toggle(id)}
                />
              </li>
            );
          })}
        </ul>
        {shown && shown.pages > 1 && (
          <div className="page-actions">
            <Button variant="secondary" disabled={page <= 1} onClick={() => setPage(page - 1)}>
              Previous
            </Button>
            <Button
              variant="secondary"
              disabled={page >= shown.pages}
              onClick={() => setPage(page + 1)}
            >
              Next
            </Button>
          </div>
        )}
      </div>
    </Dialog>
  );
}
