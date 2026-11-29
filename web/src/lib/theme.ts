export type Theme = "light" | "dark";

export const THEME_STORAGE_KEY = "bera-theme";
export const DEFAULT_THEME: Theme = "dark";

/** Anything other than a saved "light" means the default (dark), so a bad value never breaks the page. */
export function parseTheme(value: unknown): Theme {
  return value === "light" ? "light" : DEFAULT_THEME;
}

/** Storage can be blocked or throw (private windows, blocked cookies); never let that matter. */
export function readStoredTheme(storage: Pick<Storage, "getItem"> = window.localStorage): Theme {
  try {
    return parseTheme(storage.getItem(THEME_STORAGE_KEY));
  } catch {
    return DEFAULT_THEME;
  }
}

export function storeTheme(theme: Theme, storage: Pick<Storage, "setItem"> = window.localStorage) {
  try {
    storage.setItem(THEME_STORAGE_KEY, theme);
  } catch {
    // The choice still applies to this visit; it just is not remembered.
  }
}

export function applyTheme(theme: Theme, root: HTMLElement = document.documentElement) {
  root.dataset.theme = theme;
}

/** Runs before the first paint so the chosen theme never flashes the other one. */
export const themeInitScript = `try{var t=localStorage.getItem(${JSON.stringify(THEME_STORAGE_KEY)});document.documentElement.dataset.theme=t==="light"?"light":"${DEFAULT_THEME}"}catch(e){document.documentElement.dataset.theme="${DEFAULT_THEME}"}`;
