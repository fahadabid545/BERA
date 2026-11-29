import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ProjectAccess } from "./ProjectAccess";

const fetchMock = vi.fn();
function reply(status: number, body: unknown) {
  fetchMock.mockResolvedValueOnce({ ok: status < 400, status, json: async () => body });
}
const MEMBERS = [
  { id: 1, name: "Olga", role: "owner", status: "active" },
  { id: 2, name: "Mina", role: "member", status: "active" },
  { id: 3, name: "Gone", role: "member", status: "removed" },
];
function open(access: unknown) {
  reply(200, access);
  reply(200, MEMBERS);
  render(<ProjectAccess projectId="p1" />);
}

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("project access", () => {
  it("lists no members while everyone may see the project", async () => {
    open({ everyone: true, member_ids: [] });
    await screen.findByRole("button", { name: "Everyone", pressed: true });
    expect(screen.queryByLabelText("Mina")).toBeNull();
  });

  it("offers only active members who are not owners when members are chosen", async () => {
    open({ everyone: false, member_ids: [2] });
    expect(((await screen.findByLabelText("Mina")) as HTMLInputElement).checked).toBe(true);
    expect(screen.queryByLabelText("Olga")).toBeNull();
    expect(screen.queryByLabelText("Gone")).toBeNull();
  });

  it("saves the chosen members and confirms in a popup", async () => {
    open({ everyone: true, member_ids: [] });
    await userEvent.click(await screen.findByRole("button", { name: "Chosen members" }));
    await userEvent.click(await screen.findByLabelText("Mina"));
    reply(200, { everyone: false, member_ids: [2] });
    await userEvent.click(screen.getByRole("button", { name: "Save access" }));
    await screen.findByText("Access saved");
    const [, options] = fetchMock.mock.calls.at(-1)!;
    expect(JSON.parse(options.body)).toEqual({ everyone: false, member_ids: [2] });
  });

  it("cannot save until something changes", async () => {
    open({ everyone: true, member_ids: [] });
    await screen.findByRole("button", { name: "Everyone", pressed: true });
    expect(
      (screen.getByRole("button", { name: "Save access" }) as HTMLButtonElement).disabled,
    ).toBe(true);
  });

  it("shows the server's message when saving is refused", async () => {
    open({ everyone: true, member_ids: [] });
    await userEvent.click(await screen.findByRole("button", { name: "Chosen members" }));
    reply(400, { error: { code: "invalid", message: "Choose at least one member." } });
    await userEvent.click(screen.getByRole("button", { name: "Save access" }));
    expect((await screen.findByRole("alert")).textContent).toContain("Choose at least one member.");
  });
});
