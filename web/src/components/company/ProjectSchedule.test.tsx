import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ProjectSchedule } from "./ProjectSchedule";

const fetchMock = vi.fn();
function reply(status: number, body: unknown) {
  fetchMock.mockResolvedValueOnce({ ok: status < 400, status, json: async () => body });
}
const EMPTY = { closes_on: null, keep_cvs_days: null, auto_shortlist: false };

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("project schedule", () => {
  it("shows the saved dates and cannot save until something changes", async () => {
    reply(200, { ...EMPTY, closes_on: "2026-12-31", keep_cvs_days: 30 });
    render(<ProjectSchedule projectId="p1" readOnly={false} />);
    expect(((await screen.findByLabelText("Close date")) as HTMLInputElement).value).toBe(
      "2026-12-31",
    );
    expect((screen.getByLabelText("Delete CVs after (days)") as HTMLInputElement).value).toBe("30");
    expect(
      (screen.getByRole("button", { name: "Save schedule" }) as HTMLButtonElement).disabled,
    ).toBe(true);
  });

  it("sends only the two schedule fields, then confirms in a popup", async () => {
    reply(200, EMPTY);
    render(<ProjectSchedule projectId="p1" readOnly={false} />);
    await userEvent.type(await screen.findByLabelText("Delete CVs after (days)"), "30");
    reply(200, { ...EMPTY, keep_cvs_days: 30 });
    await userEvent.click(screen.getByRole("button", { name: "Save schedule" }));
    await screen.findByText("Schedule saved");
    const [, options] = fetchMock.mock.calls.at(-1)!;
    expect(JSON.parse(options.body)).toEqual({ closes_on: null, keep_cvs_days: 30 });
  });

  it("clears a value by emptying the field", async () => {
    reply(200, { ...EMPTY, keep_cvs_days: 30 });
    render(<ProjectSchedule projectId="p1" readOnly={false} />);
    await userEvent.clear(await screen.findByLabelText("Delete CVs after (days)"));
    reply(200, EMPTY);
    await userEvent.click(screen.getByRole("button", { name: "Save schedule" }));
    await screen.findByText("Schedule saved");
    const [, options] = fetchMock.mock.calls.at(-1)!;
    expect(JSON.parse(options.body).keep_cvs_days).toBeNull();
  });

  it("shows a refused number next to its field", async () => {
    reply(200, EMPTY);
    render(<ProjectSchedule projectId="p1" readOnly={false} />);
    await userEvent.type(await screen.findByLabelText("Delete CVs after (days)"), "900");
    reply(400, {
      error: {
        code: "invalid",
        message: "Check the form.",
        fields: { keep_cvs_days: "Choose at most 365 days." },
      },
    });
    await userEvent.click(screen.getByRole("button", { name: "Save schedule" }));
    expect(await screen.findByText("Choose at most 365 days.")).toBeTruthy();
  });

  it("is read-only on an archived project", async () => {
    reply(200, EMPTY);
    render(<ProjectSchedule projectId="p1" readOnly />);
    await screen.findByLabelText("Close date");
    expect(screen.queryByRole("button", { name: "Save schedule" })).toBeNull();
  });
});
