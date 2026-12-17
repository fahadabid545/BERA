import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import GoogleSignUpPage from "./page";

const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));

function stubServer(reply: { status?: number; body: unknown }) {
  const fetchMock = vi.fn(async (path: string, _init?: RequestInit) => {
    if (path.endsWith("/country/")) {
      return new Response(JSON.stringify({ country: "ZZ" }), { status: 200 });
    }
    return new Response(JSON.stringify(reply.body), { status: reply.status ?? 200 });
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

const submitCalls = (fetchMock: ReturnType<typeof stubServer>) =>
  fetchMock.mock.calls.filter(([path]) => String(path).endsWith("/google/signup/"));

beforeEach(() => {
  push.mockReset();
  sessionStorage.setItem("google_signup_ticket", "fake-ticket");
});
afterEach(() => {
  vi.unstubAllGlobals();
  sessionStorage.clear();
});

describe("finishing a Google sign-up", () => {
  it("asks for the account details but no email or password", () => {
    stubServer({ body: {} });
    render(<GoogleSignUpPage />);
    for (const label of ["Company name", "Your name", "Country", "Phone"]) {
      expect(screen.getByLabelText(label)).toBeTruthy();
    }
    expect(screen.queryByLabelText("Email")).toBeNull();
    expect(screen.queryByLabelText("Password")).toBeNull();
  });

  it("sends the ticket with the details, then signs in and clears the ticket", async () => {
    const server = stubServer({ body: { status: "ok" } });
    render(<GoogleSignUpPage />);
    await userEvent.click(screen.getByRole("button", { name: "Personal" }));
    await userEvent.type(screen.getByLabelText("Your name"), "Fake Person");
    await userEvent.click(screen.getByRole("checkbox"));
    await userEvent.click(screen.getByRole("button", { name: "Create account" }));
    await waitFor(() => expect(push).toHaveBeenCalled());
    const body = JSON.parse(String(submitCalls(server)[0][1]?.body));
    expect(body).toMatchObject({
      ticket: "fake-ticket",
      account_type: "personal",
      name: "Fake Person",
      accept_terms: true,
    });
    expect(sessionStorage.getItem("google_signup_ticket")).toBeNull();
  });

  it("shows the server's field mistakes and stays on the page", async () => {
    stubServer({
      status: 400,
      body: {
        error: { code: "invalid", message: "Check the form.", fields: { industry: "Required." } },
      },
    });
    render(<GoogleSignUpPage />);
    await userEvent.click(screen.getByRole("button", { name: "Create account" }));
    expect(await screen.findByText("Required.")).toBeTruthy();
    expect(push).not.toHaveBeenCalled();
  });

  it("asks to start again when there is no ticket, without calling the server", async () => {
    sessionStorage.clear();
    const server = stubServer({ body: {} });
    render(<GoogleSignUpPage />);
    await userEvent.click(screen.getByRole("button", { name: "Create account" }));
    expect((await screen.findByRole("alert")).textContent).toContain("start again");
    expect(submitCalls(server)).toHaveLength(0);
  });
});
