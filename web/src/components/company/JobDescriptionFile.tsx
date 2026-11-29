"use client";

import { useState } from "react";

import { Input } from "@/components/ui";
import { uploadFiles, type ApiError } from "@/lib/api";

/** The project's original job description file: download it, or replace it (its text becomes
 * the job description). `onReplaced` receives the project as the server describes it. */
export function JobDescriptionFile({
  projectId,
  fileName,
  readOnly,
  onReplaced,
}: {
  projectId: string;
  fileName: string;
  readOnly: boolean;
  onReplaced: () => void;
}) {
  const url = `/api/company/projects/${projectId}/description-file/`;
  const [error, setError] = useState<ApiError | null>(null);
  const [busy, setBusy] = useState(false);

  async function replace(file: File | undefined) {
    if (!file) return;
    setError(null);
    setBusy(true);
    const result = await uploadFiles(url, [file], () => {});
    setBusy(false);
    if (result.ok) onReplaced();
    else setError(result.error);
  }

  return (
    <div className="page-form">
      {fileName && (
        <p>
          <a href={url} download>
            {fileName}
          </a>
        </p>
      )}
      {!readOnly && (
        <Input
          label="Replace job description file"
          type="file"
          accept=".pdf,.docx"
          disabled={busy}
          error={error ? (error.fields?.file ?? error.message) : undefined}
          onChange={(event) => {
            void replace(event.target.files?.[0]);
            event.target.value = "";
          }}
        />
      )}
    </div>
  );
}
