"use client";

import { useEffect, useRef, useState } from "react";

import { NEW_PROJECT_HREF } from "@/components/company/links";
import { Button, ButtonLink, EmptyState, Input, Select, SegmentedControl } from "@/components/ui";
import { getJson, type ApiError } from "@/lib/api";
import {
  PROJECT_CARD_STYLES,
  readProjectCardStyle,
  writeProjectCardStyle,
  type ProjectCardStyle,
} from "@/lib/projectCardStyle";

import { ProjectCard, type ProjectRow } from "./ProjectCards";

const LIST_URL = "/api/company/projects/";

type Page = {
  results: ProjectRow[];
  page: number;
  pages: number;
  total: number;
  labels: string[];
};

const SORTS = [
  { value: "updated", label: "Last updated" },
  { value: "title", label: "Title" },
  { value: "best_score", label: "Best score" },
];
const FILTERS = [
  { value: "active", label: "Active" },
  { value: "archived", label: "Archived" },
  { value: "all", label: "All" },
];

/** The company's projects with search, sort, filter and paging; the server does all of it. */
export function ProjectsList() {
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState("updated");
  const [status, setStatus] = useState("active");
  const [label, setLabel] = useState("");
  const [page, setPage] = useState(1);
  const [loaded, setLoaded] = useState<Page | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const latestRequest = useRef(0);
  const [cardStyle, setCardStyle] = useState<ProjectCardStyle>("ticket");
  // Read after mount: the server render has no browser storage.
  useEffect(() => setCardStyle(readProjectCardStyle()), []);
  function chooseCardStyle(next: string) {
    setCardStyle(next as ProjectCardStyle);
    writeProjectCardStyle(next as ProjectCardStyle);
  }

  useEffect(() => {
    const request = ++latestRequest.current;
    const query = new URLSearchParams({ sort, status, page: String(page) });
    if (search.trim()) query.set("search", search.trim());
    if (label) query.set("label", label);
    void getJson<Page>(`${LIST_URL}?${query}`).then((result) => {
      if (request !== latestRequest.current) return; // a newer search already replaced this one
      if (result.ok) {
        setLoaded(result.data);
        setError(null);
      } else setError(result.error);
    });
  }, [search, sort, status, label, page]);

  // Changing what is asked for starts again from the first page.
  const change = (apply: () => void) => {
    apply();
    setPage(1);
  };

  return (
    <div className="page-stack">
      <div className="page-actions">
        <SegmentedControl
          label="Card style"
          value={cardStyle}
          options={[...PROJECT_CARD_STYLES]}
          onChange={chooseCardStyle}
        />
        <ButtonLink href={NEW_PROJECT_HREF}>New project</ButtonLink>
      </div>
      <div className="page-actions">
        <Input
          label="Search"
          type="search"
          value={search}
          onChange={(event) => change(() => setSearch(event.target.value))}
        />
        <Select
          label="Sort by"
          options={SORTS}
          value={sort}
          onChange={(event) => change(() => setSort(event.target.value))}
        />
        <Select
          label="Show"
          options={FILTERS}
          value={status}
          onChange={(event) => change(() => setStatus(event.target.value))}
        />
        {(loaded?.labels.length ?? 0) > 0 && (
          <Select
            label="Label"
            options={[
              { value: "", label: "All labels" },
              ...(loaded?.labels ?? []).map((name) => ({ value: name, label: name })),
            ]}
            value={label}
            onChange={(event) => change(() => setLabel(event.target.value))}
          />
        )}
      </div>
      {error && (
        <p className="ui-error" role="alert">
          {error.message}
        </p>
      )}
      {loaded && loaded.results.length === 0 && <EmptyState>No projects found.</EmptyState>}
      {loaded && loaded.results.length > 0 && (
        <ul className="project-cards" aria-label="Projects">
          {loaded.results.map((row, position) => (
            <li key={row.id}>
              <ProjectCard row={row} position={position} cardStyle={cardStyle} />
            </li>
          ))}
        </ul>
      )}
      {loaded && loaded.pages > 1 && (
        <div className="pager">
          <Button variant="secondary" disabled={page <= 1} onClick={() => setPage(page - 1)}>
            Previous
          </Button>
          <span>
            Page {loaded.page} of {loaded.pages}
          </span>
          <Button
            variant="secondary"
            disabled={page >= loaded.pages}
            onClick={() => setPage(page + 1)}
          >
            Next
          </Button>
        </div>
      )}
    </div>
  );
}
