import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ScreenNewCandidates } from "./ScreenNewCandidates";

const fetchMock = vi.fn();
const ESTIMATE_URL = "/api/company/projects/p1/cvs/estimate/";
const RULES = {
  allowed_types: ["pdf"],
  max_file_size_mb: 10,
  max_files_per_batch: 30,
  max_files_in_progress: 60,
  files_in_progress: 0,
  parallel_uploads: 3,
  blocked: null,
};
const held = (over: object = {}) => ({
  cvs: 4,
  estimated_cost: "0.120000",
  limits: {
    cvs_this_month: { used: 30, limit: 500 },
    cvs_in_project: { used: 8, limit: 50 },
  },
  blocked: false,
  message: "",
  ...over,
});

function serve(estimate: object, confirmStatus = 200) {
  fetchMock.mockImplementation(async (path: string, init?: RequestInit) => {
    if (path === ESTIMATE_URL && init?.method === "POST") {
      return confirmStatus < 400
        ? { ok: true, status: 200, json: async () => ({ confirmed: 4 }) }
        : {
            ok: false,
            status: confirmStatus,
            json: async () => ({ error: { code: "x", message: "Something went wrong." } }),
          };
    }
    if (path === ESTIMATE_URL) return { ok: true, status: 200, json: async () => estimate };
    return { ok: true, status: 200, json: async () => RULES };
  });
}
const open = async () =>
  userEvent.click(screen.getByRole("button", { name: "Screen new candidates" }));
const posts = () => fetchMock.mock.calls.filter((call) => call[1]?.method === "POST");

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("screen new candidates", () => {
  it("asks nothing until the popup is opened", () => {
    serve(held());
    render(<ScreenNewCandidates projectId="p1" />);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("shows the upload area and the count, cost and limits of the CVs held", async () => {
    serve(held());
    render(<ScreenNewCandidates projectId="p1" />);
    await open();
    expect(await screen.findByRole("button", { name: "Upload CVs" })).toBeTruthy();
    const list = await screen.findByRole("list", { name: "Cost estimate" });
    expect(list.textContent).toContain("CVs: 4");
    expect(list.textContent).toContain("Approximate cost: $0.120000");
    expect(list.textContent).toContain("CVs this month: 30 of 500");
    expect(list.textContent).toContain("CVs in this project: 8 of 50");
  });

  it("releases the held CVs only after the person agrees", async () => {
    serve(held());
    render(<ScreenNewCandidates projectId="p1" />);
    await open();
    await screen.findByRole("list", { name: "Cost estimate" });
    expect(posts()).toHaveLength(0);
    await userEvent.click(screen.getByRole("button", { name: "Process CVs" }));
    expect(await screen.findByText("Screening started")).toBeTruthy();
    expect(posts()).toHaveLength(1);
    expect(JSON.parse(posts()[0][1].body as string)).toEqual({});
  });

  it("says so when no CV is waiting and offers no way to process", async () => {
    serve(held({ cvs: 0 }));
    render(<ScreenNewCandidates projectId="p1" />);
    await open();
    expect(await screen.findByText("No CVs are waiting to be screened.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Process CVs" })).toBeNull();
  });

  it("offers no way to process while AI work is not allowed, and says why", async () => {
    serve(held({ blocked: true, message: "Your subscription has ended." }));
    render(<ScreenNewCandidates projectId="p1" />);
    await open();
    expect((await screen.findByRole("alert")).textContent).toBe("Your subscription has ended.");
    expect(screen.queryByRole("button", { name: "Process CVs" })).toBeNull();
  });

  it("shows the server's refusal when releasing fails", async () => {
    serve(held(), 500);
    render(<ScreenNewCandidates projectId="p1" />);
    await open();
    await screen.findByRole("list", { name: "Cost estimate" });
    await userEvent.click(screen.getByRole("button", { name: "Process CVs" }));
    expect((await screen.findByRole("alert")).textContent).toBe("Something went wrong.");
    expect(screen.queryByText("Screening started")).toBeNull();
  });

  it("looks again when files were added in the popup", async () => {
    serve(held({ cvs: 0 }));
    render(<ScreenNewCandidates projectId="p1" />);
    await open();
    await screen.findByText("No CVs are waiting to be screened.");
    serve(held());
    window.dispatchEvent(new Event("cvs-held"));
    expect(await screen.findByRole("list", { name: "Cost estimate" })).toBeTruthy();
  });

  it("shows the limit as no limit when the plan has none", async () => {
    serve(
      held({
        limits: {
          cvs_this_month: { used: 30, limit: null },
          cvs_in_project: { used: 8, limit: null },
        },
      }),
    );
    render(<ScreenNewCandidates projectId="p1" />);
    await open();
    const list = await screen.findByRole("list", { name: "Cost estimate" });
    expect(list.textContent).toContain("CVs this month: 30 of no limit");
  });
});
