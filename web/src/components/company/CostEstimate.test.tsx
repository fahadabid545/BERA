import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { CostEstimate, type Estimate } from "./CostEstimate";

const estimate: Estimate = {
  cvs: 3,
  estimated_cost: "0.12",
  limits: {
    cvs_this_month: { used: 10, limit: 500 },
    cvs_in_project: { used: 3, limit: null },
  },
  blocked: false,
  message: "",
};

afterEach(cleanup);

describe("the cost estimate", () => {
  it("lists the figures as plain rows, not a bulleted centred list", () => {
    render(<CostEstimate estimate={estimate} />);
    const list = screen.getByRole("list", { name: "Cost estimate" });
    expect(list.classList.contains("cost-estimate")).toBe(true);
    expect(
      within(list)
        .getAllByRole("listitem")
        .map((item) => item.textContent),
    ).toEqual([
      "CVs: 3",
      "Approximate cost: $0.12",
      "CVs this month: 10 of 500",
      "CVs in this project: 3 of no limit",
    ]);
  });

  it("explains a block in words", () => {
    render(<CostEstimate estimate={{ ...estimate, blocked: true, message: "Over the limit." }} />);
    expect(screen.getByRole("alert").textContent).toBe("Over the limit.");
  });

  it("shows no alert when nothing is blocked", () => {
    render(<CostEstimate estimate={estimate} />);
    expect(screen.queryByRole("alert")).toBeNull();
  });
});
