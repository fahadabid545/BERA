import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { NotificationBell } from "./NotificationBell";

const fetchMock = vi.fn();
const item = (id: string, label: string, read = false) => ({
  id,
  kind: "scoring_finished",
  label,
  created_at: "2026-11-29T09:30:00Z",
  read,
});
let inbox: { refresh_seconds: number; unread: number; items: ReturnType<typeof item>[] };

beforeEach(() => {
  inbox = {
    refresh_seconds: 60,
    unread: 2,
    items: [item("1", "Project scoring finished"), item("2", "Payment failed")],
  };
  fetchMock.mockReset();
  fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
    if (init?.method === "POST") {
      inbox = {
        ...inbox,
        unread: 0,
        items: inbox.items.map((entry) => ({ ...entry, read: true })),
      };
    }
    return { ok: true, status: 200, json: async () => inbox };
  });
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("notification bell", () => {
  it("shows how many notices are new", async () => {
    render(<NotificationBell />);
    const button = await screen.findByRole("button", { name: /Notifications/ });
    expect(button.textContent).toContain("2");
  });

  it("shows no count when everything is read", async () => {
    inbox = {
      refresh_seconds: 60,
      unread: 0,
      items: [item("1", "Project scoring finished", true)],
    };
    render(<NotificationBell />);
    const button = await screen.findByRole("button", { name: /Notifications/ });
    expect(button.textContent).toBe("Notifications");
  });

  it("lists the notices on opening, marks them read, and keeps New until it is closed", async () => {
    render(<NotificationBell />);
    await userEvent.click(await screen.findByRole("button", { name: /Notifications/ }));
    const list = await screen.findByRole("list", { name: "Notifications" });
    expect(within(list).getByText("Project scoring finished")).toBeTruthy();
    expect(within(list).getAllByText("New")).toHaveLength(2);
    await waitFor(() =>
      expect(
        fetchMock.mock.calls.some(
          ([url, init]) => url === "/api/company/inbox/read/" && init?.method === "POST",
        ),
      ).toBe(true),
    );
    await userEvent.click(screen.getByRole("button", { name: "Close" }));
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Notifications" }).textContent).toBe(
        "Notifications",
      ),
    );
  });

  it("says so when there is nothing", async () => {
    inbox = { refresh_seconds: 60, unread: 0, items: [] };
    render(<NotificationBell />);
    await userEvent.click(await screen.findByRole("button", { name: /Notifications/ }));
    expect((await screen.findByRole("status")).textContent).toBe("No notifications.");
  });

  it("shows nothing when the server cannot be reached", async () => {
    fetchMock.mockResolvedValue({ ok: false, status: 500, json: async () => ({ error: {} }) });
    const { container } = render(<NotificationBell />);
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    expect(container.textContent).toBe("");
  });
});
