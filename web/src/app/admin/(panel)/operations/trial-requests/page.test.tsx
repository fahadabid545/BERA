import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import Page from "./page";

const fetchMock = vi.fn();

beforeEach(() => {
  fetchMock.mockReset();
  fetchMock.mockImplementation(async (path: string) => ({
    ok: true,
    status: 200,
    json: async () => {
      if (path.startsWith("/api/admin/settings/")) {
        return { items: [], groups: [], pages: [] };
      }
      return path === "/api/admin/plans/" ? [] : { requests: [] };
    },
  }));
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("Trial requests page", () => {
  it("shows the requests and reads the switch for the free-trial card", async () => {
    render(<Page />);
    expect(await screen.findByRole("region", { name: "Trial requests" })).toBeTruthy();
    const asked = fetchMock.mock.calls.map(([path]) => String(path));
    expect(asked).toContain("/api/admin/settings/?page=trials");
  });
});
