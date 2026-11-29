import { render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import ProjectsPage from "./page";

beforeEach(() => {
  vi.stubGlobal(
    "fetch",
    vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ results: [], page: 1, pages: 1, total: 0, page_size: 20, labels: [] }),
    }),
  );
});
afterEach(() => vi.unstubAllGlobals());

describe("projects page", () => {
  it("shows the list controls and leaves the New project button to the top bar", async () => {
    render(<ProjectsPage />);
    expect((screen.getByLabelText("Search") as HTMLInputElement).type).toBe("search");
    expect(screen.queryByRole("link", { name: "New project" })).toBeNull();
    await screen.findByText("No projects found.");
  });
});
