import { describe, expect, it } from "vitest";

import {
  applyTheme,
  parseTheme,
  readStoredTheme,
  storeTheme,
  themeInitScript,
  THEME_STORAGE_KEY,
} from "./theme";

const storageWith = (value: string | null) => ({ getItem: () => value });
const brokenStorage = {
  getItem: () => {
    throw new Error("blocked");
  },
  setItem: () => {
    throw new Error("blocked");
  },
};

describe("theme", () => {
  it("is dark unless light was saved", () => {
    expect(readStoredTheme(storageWith(null))).toBe("dark");
    expect(readStoredTheme(storageWith("light"))).toBe("light");
    expect(readStoredTheme(storageWith("dark"))).toBe("dark");
  });

  it.each(["", "LIGHT", "blue", "undefined"])("treats the saved value %j as dark", (value) => {
    expect(parseTheme(value)).toBe("dark");
  });

  it("falls back to dark when storage is blocked", () => {
    expect(readStoredTheme(brokenStorage)).toBe("dark");
  });

  it("does not fail when the choice cannot be saved", () => {
    expect(() => storeTheme("dark", brokenStorage)).not.toThrow();
  });

  it("remembers the choice under one key", () => {
    const saved: Record<string, string> = {};
    storeTheme("dark", { setItem: (key, value) => void (saved[key] = value) });
    expect(saved).toEqual({ [THEME_STORAGE_KEY]: "dark" });
  });

  it("applies the theme to the page", () => {
    const root = document.createElement("html");
    applyTheme("dark", root);
    expect(root.dataset.theme).toBe("dark");
  });

  it("has a start-up script that applies the saved theme before first paint", () => {
    window.localStorage.setItem(THEME_STORAGE_KEY, "light");
    new Function(themeInitScript)();
    expect(document.documentElement.dataset.theme).toBe("light");

    window.localStorage.setItem(THEME_STORAGE_KEY, "nonsense");
    new Function(themeInitScript)();
    expect(document.documentElement.dataset.theme).toBe("dark");

    window.localStorage.clear();
    new Function(themeInitScript)();
    expect(document.documentElement.dataset.theme).toBe("dark");
  });
});
