"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState, type FormEvent } from "react";

import { BillingPrompts, isPromptKind, type PromptKind } from "@/components/company/BillingPrompt";
import { PROJECTS_HREF } from "@/components/company/links";
import { CandidatePreferences } from "@/components/company/CandidatePreferences";
import { ProjectHistory } from "@/components/company/ProjectHistory";
import { JobDescriptionFile } from "@/components/company/JobDescriptionFile";
import { ProjectLabels } from "@/components/company/ProjectLabels";
import { ProjectAccess } from "@/components/company/ProjectAccess";
import { ProjectNotices } from "@/components/company/ProjectNotices";
import { ProjectSchedule } from "@/components/company/ProjectSchedule";
import { ProjectOwner } from "@/components/company/ProjectOwner";
import { RescoreAll } from "@/components/company/RescoreAll";
import { Button, Card, Dialog, Input, Textarea } from "@/components/ui";
import { deleteJson, getJson, patchJson, postJson, putJson, type ApiError } from "@/lib/api";

type Project = {
  id: string;
  title: string;
  job_description: string;
  status: "active" | "archived";
  may_delete: boolean;
  may_change_owner?: boolean;
  owner_id?: number;
  uploads_paused?: boolean;
  description_file_name?: string;
};

/** Edit, archive, restore and delete one project. An archived project is read-only. */
export function ProjectSettings({ projectId }: { projectId: string }) {
  const router = useRouter();
  const base = `/api/company/projects/${projectId}/`;
  const [project, setProject] = useState<Project | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [saved, setSaved] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<ApiError | null>(null);
  const [prompt, setPrompt] = useState<PromptKind | null>(null);

  const load = useCallback(async () => {
    const result = await getJson<Project>(base);
    if (result.ok) setProject(result.data);
    else setError(result.error);
  }, [base]);
  useEffect(() => {
    void load();
  }, [load]);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setError(null);
    setFieldErrors({});
    const result = await patchJson<Project>(base, {
      title: String(form.get("title") ?? ""),
      job_description: String(form.get("job_description") ?? ""),
    });
    if (!result.ok) {
      setFieldErrors(result.error.fields ?? {});
      if (!result.error.fields) setError(result.error);
      return;
    }
    setProject(result.data);
    setSaved(true);
  }

  async function change(action: "archive" | "restore") {
    setError(null);
    const result = await postJson<Project>(`${base}${action}/`, {});
    if (result.ok) return setProject(result.data);
    const promptKind = result.error.details?.prompt;
    if (isPromptKind(promptKind)) return setPrompt(promptKind);
    setError(result.error);
  }

  async function duplicate() {
    setError(null);
    const result = await postJson<{ id: string }>(`${base}duplicate/`, {});
    if (result.ok) return router.push(`${PROJECTS_HREF}/${result.data.id}`);
    const promptKind = result.error.details?.prompt;
    if (isPromptKind(promptKind)) return setPrompt(promptKind);
    setError(result.error);
  }

  async function pauseUploads(paused: boolean) {
    setError(null);
    const result = await putJson<Project>(`${base}uploads/`, { paused });
    if (result.ok) setProject(result.data);
    else setError(result.error);
  }

  async function remove(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const typed = String(new FormData(event.currentTarget).get("confirm_title") ?? "");
    setDeleteError(null);
    const result = await deleteJson(base, { confirm_title: typed });
    if (!result.ok) return setDeleteError(result.error);
    router.push(PROJECTS_HREF);
  }

  if (!project) {
    return error ? (
      <p className="ui-error" role="alert">
        {error.message}
      </p>
    ) : null;
  }
  const archived = project.status === "archived";
  const deleteFields = deleteError?.fields ?? {};
  return (
    <div className="page-stack">
      <Card className="settings-card" aria-labelledby="settings-details">
        <h2 id="settings-details">Details</h2>
        <form className="page-form" onSubmit={save} noValidate key={project.id + project.title}>
          <Input
            label="Project title"
            name="title"
            defaultValue={project.title}
            readOnly={archived}
            error={fieldErrors.title}
          />
          <Textarea
            label="Job description"
            name="job_description"
            rows={12}
            defaultValue={project.job_description}
            readOnly={archived}
            error={fieldErrors.job_description}
          />
          {error && (
            <p className="ui-error" role="alert">
              {error.message}
            </p>
          )}
          {!archived && (
            <div className="page-actions">
              <Button type="submit">Save</Button>
            </div>
          )}
        </form>
        <JobDescriptionFile
          projectId={projectId}
          fileName={project.description_file_name ?? ""}
          readOnly={archived}
          onReplaced={() => void load()}
        />
        <ProjectLabels projectId={projectId} readOnly={archived} />
      </Card>
      <Card className="settings-card" aria-labelledby="settings-candidates">
        <h2 id="settings-candidates">Candidates and scoring</h2>
        <CandidatePreferences projectId={projectId} readOnly={archived} />
        <ProjectSchedule projectId={projectId} readOnly={archived} />
        {!archived && <RescoreAll projectId={projectId} />}
      </Card>
      <Card className="settings-card" aria-labelledby="settings-notifications">
        <h2 id="settings-notifications">Notifications</h2>
        <ProjectNotices projectId={projectId} />
      </Card>
      {project.may_change_owner && project.owner_id !== undefined && (
        <Card className="settings-card" aria-labelledby="settings-access">
          <h2 id="settings-access">Access</h2>
          <ProjectAccess projectId={projectId} />
          <ProjectOwner
            projectId={projectId}
            ownerId={project.owner_id}
            onChanged={() => void load()}
          />
        </Card>
      )}
      <Card className="settings-card" aria-labelledby="settings-history">
        <h2 id="settings-history">History</h2>
        <ProjectHistory projectId={projectId} />
      </Card>
      <Card className="settings-card" aria-labelledby="settings-danger">
        <h2 id="settings-danger">Danger zone</h2>
        <div className="page-actions">
          {archived ? (
            <Dialog
              trigger={<Button variant="secondary">Restore project</Button>}
              title="Restore project"
              confirmLabel="Restore"
              onConfirm={() => change("restore")}
            />
          ) : (
            <Dialog
              trigger={<Button variant="secondary">Archive project</Button>}
              title="Archive project"
              confirmLabel="Archive"
              onConfirm={() => change("archive")}
            />
          )}
          {!archived && (
            <Dialog
              trigger={
                <Button variant="secondary">
                  {project.uploads_paused ? "Resume uploads" : "Pause uploads"}
                </Button>
              }
              title={project.uploads_paused ? "Resume uploads" : "Pause uploads"}
              confirmLabel={project.uploads_paused ? "Resume" : "Pause"}
              onConfirm={() => void pauseUploads(!project.uploads_paused)}
            />
          )}
          <Dialog
            trigger={<Button variant="secondary">Duplicate project</Button>}
            title="Duplicate project"
            confirmLabel="Duplicate"
            onConfirm={() => void duplicate()}
          />
          {project.may_delete && (
            <Button
              variant="danger"
              onClick={() => {
                setDeleteError(null);
                setDeleting(true);
              }}
            >
              Delete project
            </Button>
          )}
        </div>
      </Card>
      <Dialog open={saved} onOpenChange={setSaved} title="Project saved" />
      <Dialog open={deleting} onOpenChange={setDeleting} title="Delete project">
        <form className="page-form" onSubmit={remove} noValidate>
          <Input
            label={`Type "${project.title}" to confirm`}
            name="confirm_title"
            autoComplete="off"
            error={deleteFields.confirm_title}
          />
          {deleteError && !deleteError.fields && (
            <p className="ui-error" role="alert">
              {deleteError.message}
            </p>
          )}
          <div className="page-actions">
            <Button type="submit" variant="danger">
              Delete project
            </Button>
          </div>
        </form>
      </Dialog>
      <BillingPrompts kind={prompt} onClose={() => setPrompt(null)} />
    </div>
  );
}
