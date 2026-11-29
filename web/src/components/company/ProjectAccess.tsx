"use client";

import { useEffect, useState } from "react";

import { Button, Checkbox, Dialog, SegmentedControl } from "@/components/ui";
import { getJson, putJson, type ApiError } from "@/lib/api";

type Access = { everyone: boolean; member_ids: number[] };
type Member = { id: number; name: string; role: string; status: string };

/** Who can open this project: everyone in the company, or chosen members. Owners always can. */
export function ProjectAccess({ projectId }: { projectId: string }) {
  const url = `/api/company/projects/${projectId}/access/`;
  const [saved, setSaved] = useState<Access | null>(null);
  const [draft, setDraft] = useState<Access | null>(null);
  const [members, setMembers] = useState<Member[]>([]);
  const [error, setError] = useState<ApiError | null>(null);
  const [done, setDone] = useState(false);

  useEffect(() => {
    void getJson<Access>(url).then((result) => {
      if (!result.ok) return setError(result.error);
      setSaved(result.data);
      setDraft(result.data);
    });
    void getJson<Member[]>("/api/company/team/members/").then((result) => {
      if (result.ok)
        setMembers(
          result.data.filter((member) => member.status === "active" && member.role !== "owner"),
        );
    });
  }, [url]);

  async function save() {
    if (!draft) return;
    setError(null);
    const result = await putJson<Access>(url, draft);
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
  const toggle = (id: number, on: boolean) =>
    setDraft({
      ...draft,
      member_ids: on ? [...draft.member_ids, id] : draft.member_ids.filter((kept) => kept !== id),
    });
  return (
    <section className="page-form" aria-labelledby="project-access">
      <h2 id="project-access">Who can see this project</h2>
      <SegmentedControl
        label="Who can see this project"
        value={draft.everyone ? "everyone" : "chosen"}
        options={[
          { value: "everyone", label: "Everyone" },
          { value: "chosen", label: "Chosen members" },
        ]}
        onChange={(value) => setDraft({ ...draft, everyone: value === "everyone" })}
      />
      {!draft.everyone &&
        members.map((member) => (
          <Checkbox
            key={member.id}
            label={member.name}
            checked={draft.member_ids.includes(member.id)}
            onChange={(event) => toggle(member.id, event.target.checked)}
          />
        ))}
      {error && (
        <p className="ui-error" role="alert">
          {error.message}
        </p>
      )}
      <div className="page-actions">
        <Button disabled={!changed} onClick={() => void save()}>
          Save access
        </Button>
      </div>
      <Dialog open={done} onOpenChange={setDone} title="Access saved" />
    </section>
  );
}
