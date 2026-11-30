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

const row = (id: string, file: string, score: string) => ({
  candidate_id: id,
  file_name: file,
  name: "",
  score,
});
const candidatePage = (rows: object[], pages = 1) => ({ page: 1, pages, rows });

function serve(
  first: object,
  after?: object,
  status = 200,
  searchPage: object = candidatePage([]),
) {
  fetchMock.mockImplementation(async (path: string, init?: RequestInit) => {
    if (path.includes("/candidates/"))
      return { ok: true, status: 200, json: async () => searchPage };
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

  describe("the add candidates popup", () => {
    const BOTH = [row("k1", "jane.pdf", "90.0"), row("k2", "omar.pdf", "70.0")];
    const open = async () => {
      await userEvent.click(await screen.findByRole("button", { name: "Add candidates" }));
      return screen.findByRole("dialog", { name: "Add candidates" });
    };

    it("lists candidates, shows those already on the list as ticked and locked", async () => {
      serve(listed([TWO[0]]), undefined, 200, candidatePage(BOTH));
      render(<ComparisonList projectId="p1" />);
      const dialog = await open();
      const onList = await within(dialog).findByRole("checkbox", { name: /jane.pdf.*on the list/ });
      expect((onList as HTMLInputElement).checked).toBe(true);
      expect((onList as HTMLInputElement).disabled).toBe(true);
      expect(
        (within(dialog).getByRole("checkbox", { name: /omar.pdf/ }) as HTMLInputElement).checked,
      ).toBe(false);
    });

    it("adds only the ticked candidates, then closes", async () => {
      serve(listed([TWO[0]]), listed(TWO, true), 200, candidatePage(BOTH));
      render(<ComparisonList projectId="p1" />);
      const dialog = await open();
      await userEvent.click(await within(dialog).findByRole("checkbox", { name: /omar.pdf/ }));
      await userEvent.click(within(dialog).getByRole("button", { name: "Add selected" }));
      expect(await screen.findByRole("link", { name: "omar.pdf" })).toBeTruthy();
      expect(JSON.parse(changes()[0][1].body as string)).toEqual({ candidate_ids: ["k2"] });
      expect(screen.queryByRole("dialog")).toBeNull();
    });

    it("cannot add until someone is ticked", async () => {
      serve(listed([TWO[0]]), undefined, 200, candidatePage(BOTH));
      render(<ComparisonList projectId="p1" />);
      const dialog = await open();
      await within(dialog).findByRole("checkbox", { name: /omar.pdf/ });
      expect(
        (within(dialog).getByRole("button", { name: "Add selected" }) as HTMLButtonElement)
          .disabled,
      ).toBe(true);
    });

    it("searches by what is typed, starting again from the first page", async () => {
      serve(listed([]), undefined, 200, candidatePage(BOTH, 2));
      render(<ComparisonList projectId="p1" />);
      const dialog = await open();
      await userEvent.click(await within(dialog).findByRole("button", { name: "Next" }));
      await userEvent.type(within(dialog).getByRole("searchbox"), "omar");
      const last = fetchMock.mock.calls
        .filter((call) => String(call[0]).includes("/candidates/"))
        .at(-1);
      expect(String(last?.[0])).toContain("q=omar");
      expect(String(last?.[0])).toContain("page=1");
    });

    it("says so when nobody matches", async () => {
      serve(listed(TWO), undefined, 200, candidatePage([]));
      render(<ComparisonList projectId="p1" />);
      const dialog = await open();
      expect(await within(dialog).findByText("No candidates found.")).toBeTruthy();
    });

    it("shows the server's message when the candidates cannot be read", async () => {
      fetchMock.mockImplementation(async (path: string) =>
        path.includes("/candidates/")
          ? {
              ok: false,
              status: 500,
              json: async () => ({ error: { code: "x", message: "Try again." } }),
            }
          : { ok: true, status: 200, json: async () => listed(TWO) },
      );
      render(<ComparisonList projectId="p1" />);
      const dialog = await open();
      expect((await within(dialog).findByRole("alert")).textContent).toBe("Try again.");
    });

    it("keeps nothing ticked when the popup is closed and opened again", async () => {
      serve(listed([TWO[0]]), undefined, 200, candidatePage(BOTH));
      render(<ComparisonList projectId="p1" />);
      let dialog = await open();
      await userEvent.click(await within(dialog).findByRole("checkbox", { name: /omar.pdf/ }));
      await userEvent.click(within(dialog).getByRole("button", { name: "Close" }));
      dialog = await open();
      const again = await within(dialog).findByRole("checkbox", { name: /omar.pdf/ });
      expect((again as HTMLInputElement).checked).toBe(false);
    });
  });
});
