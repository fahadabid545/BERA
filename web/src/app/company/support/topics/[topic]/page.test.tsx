import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import HelpTopicPage, { generateStaticParams } from "./page";

vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("not found");
  },
}));

afterEach(cleanup);

describe("help topic page", () => {
  it("names the topic and says there are no articles yet", async () => {
    render(await HelpTopicPage({ params: Promise.resolve({ topic: "billing" }) }));
    expect(screen.getByRole("heading", { name: "Billing and plans" })).toBeTruthy();
    expect(screen.getByRole("status").textContent).toBe("No articles yet.");
    expect(screen.getByRole("link", { name: "Back to help" }).getAttribute("href")).toBe(
      "/company/support",
    );
  });

  it("is not found for an unknown topic", async () => {
    await expect(HelpTopicPage({ params: Promise.resolve({ topic: "nope" }) })).rejects.toThrow(
      "not found",
    );
  });

  it("builds a page for every topic", () => {
    expect(generateStaticParams()).toHaveLength(6);
  });
});
