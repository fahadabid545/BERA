import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { JobDescriptionFile } from "./JobDescriptionFile";

const uploadFiles = vi.fn();
vi.mock("@/lib/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/api")>()),
  uploadFiles: (...args: unknown[]) => uploadFiles(...args),
}));

beforeEach(() => uploadFiles.mockReset());
afterEach(cleanup);

const pick = () =>
  userEvent.upload(
    screen.getByLabelText("Replace job description file"),
    new File(["x"], "new.docx"),
  );

describe("job description file", () => {
  it("links the stored original for download", () => {
    render(
      <JobDescriptionFile
        projectId="p1"
        fileName="job.docx"
        readOnly={false}
        onReplaced={vi.fn()}
      />,
    );
    const link = screen.getByRole("link", { name: "job.docx" });
    expect(link.getAttribute("href")).toBe("/api/company/projects/p1/description-file/");
  });

  it("offers no download when the description was typed", () => {
    render(<JobDescriptionFile projectId="p1" fileName="" readOnly={false} onReplaced={vi.fn()} />);
    expect(screen.queryByRole("link")).toBeNull();
  });

  it("uploads the replacement and tells the page to reload", async () => {
    uploadFiles.mockResolvedValue({ ok: true, data: {} });
    const onReplaced = vi.fn();
    render(
      <JobDescriptionFile projectId="p1" fileName="" readOnly={false} onReplaced={onReplaced} />,
    );
    await pick();
    await waitFor(() => expect(onReplaced).toHaveBeenCalled());
    expect(uploadFiles.mock.calls[0][0]).toBe("/api/company/projects/p1/description-file/");
  });

  it("shows why a file was refused and does not reload", async () => {
    uploadFiles.mockResolvedValue({
      ok: false,
      error: {
        code: "invalid",
        message: "Bad.",
        fields: { file: "This file type is not accepted." },
      },
    });
    const onReplaced = vi.fn();
    render(
      <JobDescriptionFile projectId="p1" fileName="" readOnly={false} onReplaced={onReplaced} />,
    );
    await pick();
    expect(await screen.findByText("This file type is not accepted.")).toBeTruthy();
    expect(onReplaced).not.toHaveBeenCalled();
  });

  it("cannot be replaced on an archived project", () => {
    render(<JobDescriptionFile projectId="p1" fileName="job.docx" readOnly onReplaced={vi.fn()} />);
    expect(screen.queryByLabelText("Replace job description file")).toBeNull();
  });
});
