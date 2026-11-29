import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CandidateCv } from "./CandidateCv";

const BASE = "/api/company/projects/p1/candidates/k1/";
const fetchMock = vi.fn();
const body = {
  segments: [
    { text: "Eight years of ", requirement_id: null },
    { text: "Python and Django", requirement_id: "r1" },
    { text: " work.", requirement_id: null },
  ],
  requirements: [{ id: "r1", text: "Five years of Python", verdict: "met" }],
  unmatched: 0,
};

function answer(reply: unknown, ok = true, status = 200) {
  fetchMock.mockResolvedValue({ ok, status, json: async () => reply });
}

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const openHighlights = async () =>
  userEvent.click(screen.getByRole("button", { name: "Highlights" }));

describe("candidate CV", () => {
  it("opens on the original, with a preview and the download", () => {
    render(<CandidateCv base={BASE} canPreview />);
    expect(screen.getByTitle("CV preview").getAttribute("src")).toBe(`${BASE}cv/`);
    expect(screen.getByRole("link", { name: "Download CV" }).getAttribute("href")).toBe(
      `${BASE}cv/?download=1`,
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("shows no preview for a file that cannot be previewed", () => {
    render(<CandidateCv base={BASE} canPreview={false} />);
    expect(screen.queryByTitle("CV preview")).toBeNull();
  });

  it("shows the text with the quote marked, numbered and explained", async () => {
    answer(body);
    const { container } = render(<CandidateCv base={BASE} canPreview />);
    await openHighlights();
    const mark = await waitFor(() => {
      const found = container.querySelector("mark");
      if (!found) throw new Error("not yet");
      return found;
    });
    expect(mark.textContent).toBe("Python and Django1");
    const legend = screen.getByRole("list", { name: "Highlighted requirements" });
    expect(within(legend).getByText(/Five years of Python/).textContent).toContain("Met");
    expect(screen.getByLabelText("CV text").textContent).toContain("Eight years of");
    expect(fetchMock.mock.calls[0][0]).toBe(`${BASE}cv-text/`);
    expect(screen.queryByTitle("CV preview")).toBeNull();
  });

  it("says how many quotes could not be found", async () => {
    answer({ ...body, unmatched: 2 });
    render(<CandidateCv base={BASE} canPreview />);
    await openHighlights();
    expect((await screen.findByRole("status")).textContent).toBe("2 quotes not found in the text.");
  });

  it("says so in the server's words when the text cannot be read", async () => {
    answer(
      { error: { code: "cv_unreadable", message: "We could not read this file." } },
      false,
      422,
    );
    render(<CandidateCv base={BASE} canPreview />);
    await openHighlights();
    expect((await screen.findByRole("alert")).textContent).toBe("We could not read this file.");
  });

  it("comes back to the original from the highlights", async () => {
    answer(body);
    render(<CandidateCv base={BASE} canPreview />);
    await openHighlights();
    await screen.findByLabelText("CV text");
    await userEvent.click(screen.getByRole("button", { name: "Original" }));
    expect(screen.getByTitle("CV preview")).toBeTruthy();
  });
});
