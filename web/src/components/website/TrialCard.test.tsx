import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import { TrialCard } from "./TrialCard";

type Answers = {
  enabled?: boolean;
  status?: string | null;
  post?: { status: number; body: unknown };
};

function stubServer({ enabled = true, status = null, post }: Answers = {}) {
  const fetchMock = vi.fn(async (path: string, init?: RequestInit) => {
    if (path.endsWith("/trial-offer/")) return new Response(JSON.stringify({ enabled }));
    if (init?.method === "POST") {
      const answer = post ?? { status: 201, body: { status: "pending" } };
      return new Response(JSON.stringify(answer.body), { status: answer.status });
    }
    return new Response(JSON.stringify({ status }));
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

afterEach(() => vi.unstubAllGlobals());

describe("the free trial card", () => {
  it("is not shown while the admin has it switched off", async () => {
    const server = stubServer({ enabled: false });
    render(<TrialCard visitor="signed_out" tint="lime" />);
    await waitFor(() => expect(server).toHaveBeenCalled());
    expect(screen.queryByRole("heading", { name: "Free trial" })).toBeNull();
  });

  it("is shown once the admin switches it on", async () => {
    stubServer();
    render(<TrialCard visitor="signed_out" tint="lime" />);
    expect(await screen.findByRole("heading", { name: "Free trial" })).toBeTruthy();
  });

  it("sends a visitor with no account to sign up, then on to billing", async () => {
    stubServer();
    render(<TrialCard visitor="signed_out" tint="lime" />);
    const link = await screen.findByRole("link", { name: "Request free trial" });
    expect(link.getAttribute("href")).toBe("/signup?next=%2Fcompany%2Fbilling");
  });

  it("lets a signed-in owner send the request and says it was sent", async () => {
    const server = stubServer();
    render(<TrialCard visitor="owner" tint="lime" />);
    await userEvent.click(await screen.findByRole("button", { name: "Request free trial" }));
    expect(await screen.findByRole("dialog", { name: "Request sent" })).toBeTruthy();
    const posts = server.mock.calls.filter(([, init]) => init?.method === "POST");
    expect(posts.map(([path]) => path)).toEqual(["/api/company/billing/trial/request/"]);
    expect(await screen.findByText("Request pending")).toBeTruthy();
  });

  it("shows the request as pending, without a button, when one is waiting", async () => {
    stubServer({ status: "pending" });
    render(<TrialCard visitor="owner" tint="lime" />);
    expect(await screen.findByText("Request pending")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Request free trial" })).toBeNull();
  });

  it("is hidden once the trial is approved", async () => {
    const server = stubServer({ status: "approved" });
    render(<TrialCard visitor="owner" tint="lime" />);
    await waitFor(() => expect(server.mock.calls.length).toBeGreaterThan(1));
    await waitFor(() => expect(screen.queryByRole("heading", { name: "Free trial" })).toBeNull());
  });

  it("lets a declined company ask again", async () => {
    stubServer({ status: "declined" });
    render(<TrialCard visitor="owner" tint="lime" />);
    expect(await screen.findByRole("button", { name: "Request free trial" })).toBeTruthy();
  });

  it("is hidden for a member who cannot ask", async () => {
    const server = stubServer();
    render(<TrialCard visitor="other" tint="lime" />);
    await waitFor(() => expect(server).toHaveBeenCalled());
    expect(screen.queryByRole("heading", { name: "Free trial" })).toBeNull();
  });

  it("shows the server's words when the request is refused", async () => {
    stubServer({
      post: {
        status: 409,
        body: { error: { code: "trial_used", message: "A free trial is not available." } },
      },
    });
    render(<TrialCard visitor="owner" tint="lime" />);
    await userEvent.click(await screen.findByRole("button", { name: "Request free trial" }));
    expect((await screen.findByRole("alert")).textContent).toContain("not available");
    expect(screen.queryByRole("dialog", { name: "Request sent" })).toBeNull();
  });
});
