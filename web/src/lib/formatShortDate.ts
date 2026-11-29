/** A day as "12 Oct 2026". UTC, so the same moment reads the same for everyone. */
export const formatShortDate = (iso: string) =>
  new Date(iso).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
