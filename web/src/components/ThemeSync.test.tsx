import { render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { THEME_STORAGE_KEY } from "@/lib/theme";

import { ThemeSync } from "./ThemeSync";

afterEach(() => {
  window.localStorage.clear();
  delete document.documentElement.dataset.theme;
});

describe("ThemeSync", () => {
  it("puts the saved light theme back on the page when it mounts", () => {
    window.localStorage.setItem(THEME_STORAGE_KEY, "light");
    expect(document.documentElement.dataset.theme).toBeUndefined();

    render(<ThemeSync />);

    expect(document.documentElement.dataset.theme).toBe("light");
  });

  it("uses dark when nothing is saved", () => {
    render(<ThemeSync />);
    expect(document.documentElement.dataset.theme).toBe("dark");
  });
});
