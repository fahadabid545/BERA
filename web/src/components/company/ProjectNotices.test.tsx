import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ProjectNotices } from "./ProjectNotices";

const fetchMock = vi.fn();
function reply(status: number, body: unknown) {
  fetchMock.mockResolvedValueOnce({ ok: status < 400, status, json: async () => body });
}
const OFF = { scoring_finished: false, grade_a: false };

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("project notices", () => {
  it("shows both choices as saved and cannot save until one changes", async () => {
    reply(200, { scoring_finished: true, grade_a: false });
    render(<ProjectNotices projectId="p1" />);
    const finished = (await screen.findByLabelText(
      "Email me when scoring finishes",
    )) as HTMLInputElement;
    expect(finished.checked).toBe(true);
    expect(
      (screen.getByRole("button", { name: "Save notifications" }) as HTMLButtonElement).disabled,
    ).toBe(true);
  });

  it("saves the choices and confirms in a popup", async () => {
    reply(200, OFF);
    render(<ProjectNotices projectId="p1" />);
    await userEvent.click(
      await screen.findByLabelText("Email me when a Grade A candidate arrives"),
    );
    reply(200, { scoring_finished: false, grade_a: true });
    await userEvent.click(screen.getByRole("button", { name: "Save notifications" }));
    await screen.findByText("Notifications saved");
    const [, options] = fetchMock.mock.calls.at(-1)!;
    expect(JSON.parse(options.body)).toEqual({ scoring_finished: false, grade_a: true });
  });

  it("says plainly when saving fails", async () => {
    reply(200, OFF);
    render(<ProjectNotices projectId="p1" />);
    await userEvent.click(await screen.findByLabelText("Email me when scoring finishes"));
    reply(500, { error: { code: "internal_error", message: "Something went wrong." } });
    await userEvent.click(screen.getByRole("button", { name: "Save notifications" }));
    expect((await screen.findByRole("alert")).textContent).toContain("Something went wrong.");
  });
});
