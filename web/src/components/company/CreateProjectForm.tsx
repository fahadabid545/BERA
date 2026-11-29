"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";

import { BillingPrompts, isPromptKind, type PromptKind } from "@/components/company/BillingPrompt";
import { PROJECTS_HREF } from "@/components/company/links";
import { Button, ButtonLink, Dialog, Input, Textarea } from "@/components/ui";
import { postJson, uploadFiles, type ApiError } from "@/lib/api";

const CREATE_URL = "/api/company/projects/";
const READ_FILE_URL = "/api/company/projects/read-description/";

type Warning = { code: string; message: string };
type Draft = { title: string; job_description: string };

function warningsOf(error: ApiError): Warning[] {
  return error.code === "project_warnings"
    ? ((error.details?.warnings as Warning[] | undefined) ?? [])
    : [];
}

/** The create-project form. Warnings are confirmed in a popup; a reached limit opens the
 * Upgrade (or Renewal) popup. */
export function CreateProjectForm() {
  const router = useRouter();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const [warnings, setWarnings] = useState<Warning[]>([]);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [prompt, setPrompt] = useState<PromptKind | null>(null);
  const [description, setDescription] = useState("");
  const [fileError, setFileError] = useState<string | undefined>();
  const [fileNotice, setFileNotice] = useState("");
  const [reading, setReading] = useState(false);
  // The original is kept with the project once it exists.
  const [original, setOriginal] = useState<File | null>(null);

  /** The text is read on the server and comes back into the box; the original is kept once the project is created. */
  async function readFile(file: File | undefined) {
    setFileError(undefined);
    setFileNotice("");
    if (!file) return;
    setReading(true);
    const result = await uploadFiles<{ text: string; trimmed: boolean; notice: string }>(
      READ_FILE_URL,
      [file],
      () => {},
    );
    setReading(false);
    if (!result.ok) return setFileError(result.error.fields?.file ?? result.error.message);
    setOriginal(file);
    setDescription(result.data.text);
    setFileNotice(result.data.trimmed ? "The text was shortened to fit." : result.data.notice);
  }

  async function create(values: Draft, acknowledgeWarnings: boolean) {
    setSaving(true);
    setError(null);
    const result = await postJson<{ id: string }>(CREATE_URL, {
      ...values,
      acknowledge_warnings: acknowledgeWarnings,
    });
    setSaving(false);
    if (result.ok) {
      if (original) {
        const kept = await uploadFiles(
          `${CREATE_URL}${result.data.id}/description-file/`,
          [original],
          () => {},
        );
        // The project exists, so a failed copy is retried from its settings, not from here.
        if (!kept.ok) return router.push(`${PROJECTS_HREF}/${result.data.id}/settings`);
      }
      // The requirements are drafted next, so that is where the person goes to confirm them.
      return router.push(`${PROJECTS_HREF}/${result.data.id}/requirements`);
    }
    const found = warningsOf(result.error);
    if (found.length > 0) {
      setDraft(values);
      return setWarnings(found);
    }
    const promptKind = result.error.details?.prompt;
    if (isPromptKind(promptKind)) return setPrompt(promptKind);
    setError(result.error);
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    void create(
      {
        title: String(form.get("title") ?? ""),
        job_description: String(form.get("job_description") ?? ""),
      },
      false,
    );
  }

  const fields = error?.fields ?? {};
  const generalError = error && Object.keys(fields).length === 0 ? error.message : null;
  return (
    <form className="page-form" onSubmit={submit} noValidate>
      <Input label="Project title" name="title" error={fields.title} />
      <Textarea
        label="Job description"
        name="job_description"
        rows={12}
        value={description}
        onChange={(event) => setDescription(event.target.value)}
        error={fields.job_description}
      />
      <Input
        label="Job description file (optional)"
        type="file"
        accept=".pdf,.docx"
        disabled={reading}
        onChange={(event) => {
          void readFile(event.target.files?.[0]);
          event.target.value = "";
        }}
        error={fileError}
      />
      {fileNotice && <p role="status">{fileNotice}</p>}
      {generalError && (
        <p className="ui-error" role="alert">
          {generalError}
        </p>
      )}
      <div className="page-actions">
        <Button type="submit" disabled={saving}>
          Create project
        </Button>
        <ButtonLink href={PROJECTS_HREF} variant="secondary">
          Cancel
        </ButtonLink>
      </div>
      <Dialog
        open={warnings.length > 0}
        onOpenChange={(open) => !open && setWarnings([])}
        title="Check before creating"
        confirmLabel="Create anyway"
        onConfirm={() => {
          setWarnings([]);
          if (draft) void create(draft, true);
        }}
      >
        <ul>
          {warnings.map((warning) => (
            <li key={warning.code}>{warning.message}</li>
          ))}
        </ul>
      </Dialog>
      <BillingPrompts kind={prompt} onClose={() => setPrompt(null)} />
    </form>
  );
}
