import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it } from "vitest";

import { HelpTopics } from "./HelpTopics";

afterEach(cleanup);

const cards = () =>
  screen.getAllByRole("link").map((link) => [link.textContent, link.getAttribute("href")]);

describe("help topics", () => {
  it("shows the six topics, each opening its own page", () => {
    render(<HelpTopics />);
    expect(screen.getByRole("heading", { name: "How can we help?" })).toBeTruthy();
    expect(cards()).toEqual([
      ["Scoring and requirements", "/company/support/topics/scoring"],
      ["Uploading CVs", "/company/support/topics/uploading"],
      ["Billing and plans", "/company/support/topics/billing"],
      ["Team and security", "/company/support/topics/team-security"],
      ["Sharing and exports", "/company/support/topics/sharing"],
      ["Account", "/company/support/topics/account"],
    ]);
  });

  it("narrows the cards as a word is typed, ignoring case", async () => {
    render(<HelpTopics />);
    await userEvent.type(screen.getByLabelText("Search help"), "BILL");
    expect(cards()).toEqual([["Billing and plans", "/company/support/topics/billing"]]);
  });

  it("says so when nothing matches", async () => {
    render(<HelpTopics />);
    await userEvent.type(screen.getByLabelText("Search help"), "zzz");
    expect(screen.getByRole("status").textContent).toBe("No topics found.");
    expect(screen.queryAllByRole("link")).toEqual([]);
  });
});
