import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { RoleProvider } from "./role";
import { SidebarFooter } from "./SidebarFooter";

vi.mock("next/navigation", () => ({ usePathname: () => "/company" }));

const fetchMock = vi.fn();
const usage = {
  plan_name: "Growth",
  free_access: null,
  state: "active",
  period_start: "2026-11-01",
  period_end: "2026-12-01",
  cvs: { used: 9, limit: 500, left: 491, warning: null },
  estimated_cost: "0",
  projects: { used: 1, limit: 5 },
  refresh_seconds: 60,
};

beforeEach(() => {
  fetchMock.mockReset();
  fetchMock.mockResolvedValue({ ok: true, status: 200, json: async () => usage });
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("sidebar footer", () => {
  it("shows an owner the CVs used against the plan", async () => {
    render(
      <RoleProvider value="owner">
        <SidebarFooter />
      </RoleProvider>,
    );
    const card = await screen.findByRole("group", { name: "CVs this period" });
    expect(card.textContent).toContain("9 / 500");
    expect(screen.getByRole("meter", { name: "CVs used this period" })).toBeTruthy();
  });

  it("shows a member no usage and asks the server nothing about it", () => {
    render(
      <RoleProvider value="member">
        <SidebarFooter />
      </RoleProvider>,
    );
    expect(screen.queryByRole("group", { name: "CVs this period" })).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(screen.getByRole("link", { name: "Support" })).toBeTruthy();
  });
});
