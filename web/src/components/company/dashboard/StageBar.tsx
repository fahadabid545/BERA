import { stageLabel } from "../stages";

export const STAGE_COLOURS: Record<string, string> = {
  new: "grey",
  shortlisted: "blue",
  interviewed: "violet",
  on_hold: "amber",
  selected: "green",
  rejected: "coral",
};

type Split = { flag: string; count: number }[];

function Segments({ items, onOpen }: { items: Split; onOpen: (stage: string) => void }) {
  const total = items.reduce((sum, item) => sum + item.count, 0);
  return (
    <>
      <div className="stage-bar__track">
        {items
          .filter((item) => item.count > 0)
          .map((item) => (
            <span
              key={item.flag}
              className="stage-bar__segment"
              style={{
                flexGrow: item.count,
                background: `var(--color-data-${STAGE_COLOURS[item.flag] ?? "grey"})`,
              }}
              aria-hidden="true"
            />
          ))}
        {total === 0 && <span className="stage-bar__segment stage-bar__segment--empty" />}
      </div>
      <ul className="stage-bar__legend">
        {items.map((item) => (
          <li key={item.flag}>
            <button
              type="button"
              className="stage-bar__item"
              aria-label={`${stageLabel(item.flag)}: ${item.count}`}
              onClick={() => onOpen(item.flag)}
            >
              <span
                className="stage-bar__swatch"
                style={{ background: `var(--color-data-${STAGE_COLOURS[item.flag] ?? "grey"})` }}
              />
              {stageLabel(item.flag)} <b>{item.count}</b>
            </button>
          </li>
        ))}
      </ul>
    </>
  );
}

/** Where the candidates are now: one bar from New to Selected, with Rejected kept apart. Every
 * stage opens the list of the candidates in it. */
export function StageBar({ split, onOpen }: { split: Split; onOpen: (stage: string) => void }) {
  return (
    <div className="stage-bar">
      <Segments items={split.filter((item) => item.flag !== "rejected")} onOpen={onOpen} />
      <Segments items={split.filter((item) => item.flag === "rejected")} onOpen={onOpen} />
    </div>
  );
}
