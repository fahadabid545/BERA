import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { WhereNext } from "./WhereNext";

const fetchMock = vi.fn();

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("where to next", () => {
  it("offers a signed-in visitor four ways back into the product", async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ name: "Fake Owner" }),
    });
    render(<WhereNext />);
    expect(await screen.findByText("Welcome back, Fake Owner")).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Where to next?" })).toBeTruthy();
    const hrefs = screen.getAllByRole("link").map((link) => link.getAttribute("href"));
    expect(hrefs).toEqual([
      "/company/projects/new",
      "/company/projects",
      "/company",
      "/company/candidates",
    ]);
  });

  it("shows a visitor who is not signed in nothing, and does not send them to the login page", async () => {
    fetchMock.mockResolvedValue({ ok: false, status: 401, json: async () => ({}) });
    const { container } = render(<WhereNext />);
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalled());
    expect(container.textContent).toBe("");
  });

  it("shows nothing when the server cannot be reached", async () => {
    fetchMock.mockRejectedValue(new Error("offline"));
    const { container } = render(<WhereNext />);
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalled());
    expect(container.textContent).toBe("");
  });
});
