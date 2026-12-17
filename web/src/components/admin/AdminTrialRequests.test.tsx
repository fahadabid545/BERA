import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import { AdminTrialRequests } from "./AdminTrialRequests";

const ROW = {
  id: "11111111-1111-1111-1111-111111111111",
  status: "pending",
  company_name: "Fake Ltd",
  account_type: "business",
  country: "DE",
  owner_name: "Fake Owner",
  created_at: "2026-12-01T10:00:00Z",
};

function stubServer(rows: unknown[] = [ROW], postStatus = 200) {
  const fetchMock = vi.fn(async (path: string, init?: RequestInit) => {
    if (init?.method === "POST") {
      const ok = postStatus === 200;
      const body = ok
        ? {}
        : {
            error: {
              code: "invalid_trial",
              message: "Check.",
              fields: { days: "Use 1 to 90 days." },
            },
          };
      return new Response(JSON.stringify(body), { status: postStatus });
    }
    if (path.endsWith("/plans/")) {
      return new Response(JSON.stringify([{ id: 7, name: "Fake Plan", status: "active" }]));
    }
    return new Response(JSON.stringify({ requests: rows }));
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

const posts = (server: ReturnType<typeof stubServer>) =>
  server.mock.calls.filter(([, init]) => init?.method === "POST");

afterEach(() => vi.unstubAllGlobals());

describe("trial requests in the admin panel", () => {
  it("lists the requests with the company's account type", async () => {
    stubServer();
    render(<AdminTrialRequests />);
    const row = (await screen.findByText("Fake Ltd")).closest("tr")!;
    expect(within(row).getByText("Business")).toBeTruthy();
    expect(within(row).getByText("Pending")).toBeTruthy();
  });

  it("offers Approve and Decline only on a pending request", async () => {
    stubServer([{ ...ROW, status: "declined" }]);
    render(<AdminTrialRequests />);
    await screen.findByText("Fake Ltd");
    expect(screen.queryByRole("button", { name: "Approve Fake Ltd" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Decline Fake Ltd" })).toBeNull();
  });

  it("approves with the plan, days and CVs the admin chooses", async () => {
    const server = stubServer();
    render(<AdminTrialRequests />);
    await userEvent.click(await screen.findByRole("button", { name: "Approve Fake Ltd" }));
    await userEvent.type(screen.getByLabelText("Days"), "14");
    await userEvent.type(screen.getByLabelText("CVs"), "50");
    await userEvent.click(screen.getByRole("button", { name: "Start trial" }));
    await waitFor(() => expect(posts(server)).toHaveLength(1));
    const [path, init] = posts(server)[0];
    expect(path).toBe(`/api/admin/trials/requests/${ROW.id}/approve/`);
    expect(JSON.parse(String(init?.body))).toEqual({ plan_id: 7, days: 14, cv_limit: 50 });
  });

  it("shows the server's message when the trial cannot start", async () => {
    stubServer([ROW], 400);
    render(<AdminTrialRequests />);
    await userEvent.click(await screen.findByRole("button", { name: "Approve Fake Ltd" }));
    await userEvent.click(screen.getByRole("button", { name: "Start trial" }));
    expect((await screen.findByRole("alert")).textContent).toBe("Check.");
  });

  it("asks before declining, then declines", async () => {
    const server = stubServer();
    render(<AdminTrialRequests />);
    await userEvent.click(await screen.findByRole("button", { name: "Decline Fake Ltd" }));
    expect(posts(server)).toHaveLength(0);
    await userEvent.click(screen.getByRole("button", { name: "Decline" }));
    await waitFor(() => expect(posts(server)).toHaveLength(1));
    expect(posts(server)[0][0]).toBe(`/api/admin/trials/requests/${ROW.id}/decline/`);
  });
});
