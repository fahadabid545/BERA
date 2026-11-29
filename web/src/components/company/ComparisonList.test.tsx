import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ComparisonList } from "./ComparisonList";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: vi.fn() }),
  usePathname: () => "/company/projects/p1/compare",
  useSearchParams: () => new URLSearchParams(),
}));

const fetchMock = vi.fn();
const URL = "/api/company/projects/p1/comparison/";
const counts = { met: 0, partly_met: 0, missing: 0, not_judged: 0 };
const person = (id: string, file: string, score: string) => ({
  id,
  file_name: file,
  name: "",
  stage: "new",
  score,
  grade: "A",
  outdated: false,
  label: "strong_match",
  borderline: false,
  ats_score: 70,
  must_score: "100.0",
  nice_score: null,
  capped: false,
  summary: { must: counts, nice: counts },
  results: [],
});
const listed = (candidates: object[], customised = false) => ({
  requirements: [],
  points: { met: 100, partly_met: 50, missing: 0 },
  insights: [],
  candidates,
  customised,
});
const TWO = [person("k1", "jane.pdf", "90.0"), person("k2", "omar.pdf", "70.0")];

function serve(first: object, after?: object, status = 200) {
  fetchMock.mockImplementation(async (_path: string, init?: RequestInit) => {
    const changing = init?.method === "POST" || init?.method === "DELETE";
    const answer = changing && after ? after : first;
    return status < 400 || !changing
      ? { ok: true, status: 200, json: async () => answer }
      : {
          ok: false,
          status,
          json: async () => ({ error: { code: "x", message: "Something went wrong." } }),
        };
  });
}
const changes = () =>
  fetchMock.mock.calls.filter((call) => ["POST", "DELETE"].includes(call[1]?.method));

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("the comparison list", () => {
  it("shows the list from the server, side by side", async () => {
    serve(listed(TWO));
    render(<ComparisonList projectId="p1" />);
    expect(await screen.findByRole("link", { name: "jane.pdf" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "omar.pdf" })).toBeTruthy();
    expect(fetchMock.mock.calls[0][0]).toBe(URL);
  });

  it("says so when nobody is on the list, and still offers to add everyone", async () => {
    serve(listed([]));
    render(<ComparisonList projectId="p1" />);
    expect(await screen.findByText("No candidates on the comparison list.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Add all candidates" })).toBeTruthy();
  });

  it("removes a candidate and shows the list the server answers with", async () => {
    serve(listed(TWO), listed([TWO[1]], true));
    render(<ComparisonList projectId="p1" />);
    await userEvent.click(
      await screen.findByRole("button", { name: "Remove jane.pdf from comparison" }),
    );
    await screen.findByRole("button", { name: "Reset to best candidates" });
    expect(changes()).toHaveLength(1);
    expect(changes()[0][0]).toBe(`${URL}k1/`);
    expect(changes()[0][1].method).toBe("DELETE");
    expect(screen.queryByRole("link", { name: "jane.pdf" })).toBeNull();
    expect(screen.getByRole("link", { name: "omar.pdf" })).toBeTruthy();
  });

  it("adds every candidate with one press", async () => {
    serve(listed([TWO[0]]), listed(TWO, true));
    render(<ComparisonList projectId="p1" />);
    await userEvent.click(await screen.findByRole("button", { name: "Add all candidates" }));
    expect(await screen.findByRole("link", { name: "omar.pdf" })).toBeTruthy();
    expect(changes()[0][0]).toBe(URL);
    expect(JSON.parse(changes()[0][1].body as string)).toEqual({ all: true });
  });

  it("offers to reset only after the list was changed", async () => {
    serve(listed(TWO, false));
    render(<ComparisonList projectId="p1" />);
    await screen.findByRole("link", { name: "jane.pdf" });
    expect(screen.queryByRole("button", { name: "Reset to best candidates" })).toBeNull();
  });

  it("asks before resetting, then shows the default list", async () => {
    serve(listed([TWO[1]], true), listed(TWO, false));
    render(<ComparisonList projectId="p1" />);
    await userEvent.click(await screen.findByRole("button", { name: "Reset to best candidates" }));
    expect(changes()).toHaveLength(0);
    const dialog = await screen.findByRole("dialog", { name: "Reset to best candidates" });
    await userEvent.click(within(dialog).getByRole("button", { name: "Reset" }));
    expect(await screen.findByRole("link", { name: "jane.pdf" })).toBeTruthy();
    expect(changes()[0][0]).toBe(`${URL}reset/`);
    expect(screen.queryByRole("button", { name: "Reset to best candidates" })).toBeNull();
  });

  it("keeps the list when a reset is cancelled", async () => {
    serve(listed([TWO[1]], true));
    render(<ComparisonList projectId="p1" />);
    await userEvent.click(await screen.findByRole("button", { name: "Reset to best candidates" }));
    await userEvent.click(await screen.findByRole("button", { name: "Cancel" }));
    expect(changes()).toHaveLength(0);
  });

  it("shows the server's message when a change is refused and keeps the list", async () => {
    serve(listed(TWO), undefined, 409);
    render(<ComparisonList projectId="p1" />);
    await userEvent.click(
      await screen.findByRole("button", { name: "Remove jane.pdf from comparison" }),
    );
    expect((await screen.findByRole("alert")).textContent).toBe("Something went wrong.");
    expect(screen.getByRole("link", { name: "jane.pdf" })).toBeTruthy();
  });

  it("shows the server's message when the list cannot be read", async () => {
    fetchMock.mockResolvedValue({
      ok: false,
      status: 404,
      json: async () => ({ error: { code: "not_found", message: "Not found." } }),
    });
    render(<ComparisonList projectId="p1" />);
    expect((await screen.findByRole("alert")).textContent).toBe("Not found.");
  });
});
