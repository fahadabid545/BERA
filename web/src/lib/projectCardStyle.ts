/** The card style a person chose for the projects page, kept in this browser only. Storage can be
 * blocked (private windows, cleared data); then the first style shows and nothing is saved. */
export const PROJECT_CARD_STYLES = [
  { value: "ticket", label: "Ticket" },
  { value: "spotlight", label: "Spotlight" },
  { value: "pipeline", label: "Pipeline" },
] as const;

export type ProjectCardStyle = (typeof PROJECT_CARD_STYLES)[number]["value"];

const STORAGE_KEY = "projects-card-style";
const isStyle = (value: unknown): value is ProjectCardStyle =>
  PROJECT_CARD_STYLES.some((style) => style.value === value);

export function readProjectCardStyle(): ProjectCardStyle {
  try {
    const stored = window.localStorage.getItem(STORAGE_KEY);
    return isStyle(stored) ? stored : PROJECT_CARD_STYLES[0].value;
  } catch {
    return PROJECT_CARD_STYLES[0].value;
  }
}

export function writeProjectCardStyle(style: ProjectCardStyle): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, style);
  } catch {
    // Not saved this time; the choice still holds until the page is left.
  }
}
