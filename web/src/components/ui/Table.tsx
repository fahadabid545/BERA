import type { ReactNode } from "react";

/** Scrolls sideways on narrow screens; the region is focusable so keyboard users can scroll it.
 * `sticky` keeps the header row and the first three columns in view while the rest scrolls;
 * `stickyFirst` keeps the header row and only the first column (the row names). */
export function Table({
  label,
  sticky = false,
  stickyFirst = false,
  children,
}: {
  label: string;
  sticky?: boolean;
  stickyFirst?: boolean;
  children: ReactNode;
}) {
  return (
    <div
      className={`ui-table-wrap${sticky ? " ui-table-wrap--sticky" : ""}${stickyFirst ? " ui-table-wrap--sticky-first" : ""}`}
      role="region"
      aria-label={label}
      tabIndex={0}
    >
      <table className="ui-table">{children}</table>
    </div>
  );
}
