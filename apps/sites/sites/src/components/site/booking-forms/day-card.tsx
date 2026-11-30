import type { FormsStrings } from "@/src/functions/words.function";

import { Ic } from "../icons";

/*
 * One trial date as a radio card (canvas SiteTrialBook step 2): a real radio inside the drawn
 * card, the date block, the day and hours, and "Places open" or "Full" in words. A full date is a
 * disabled radio with its reason beside it. "No date suits me" is the last card.
 */

export interface DayOption {
  key: string;
  title: string;
  meta: string;
  bookable: boolean;
  date?: { day: string; num: string; month: string };
  none?: boolean;
}

export function DayCard({
  d,
  s,
  name,
  checked,
  onPick,
}: {
  d: DayOption;
  s: FormsStrings;
  name: string;
  checked: boolean;
  onPick?: (key: string) => void;
}) {
  const off = !d.bookable;
  return (
    <label aria-disabled={off || undefined} className={off ? "st-daycard st-off" : "st-daycard"}>
      <input
        className="sr"
        defaultChecked={onPick ? undefined : checked && !off}
        checked={onPick ? checked && !off : undefined}
        disabled={off}
        name={name}
        onChange={onPick ? () => onPick(d.key) : undefined}
        required
        type="radio"
        value={d.key}
      />
      <span aria-hidden="true" className="radio" />
      {d.none ? (
        <span className="st-pict">
          <Ic name="clock" size={18} />
        </span>
      ) : d.date ? (
        <span className="st-date">
          <small>{d.date.day}</small>
          <b>{d.date.num}</b>
          <small>{d.date.month}</small>
        </span>
      ) : null}
      <span className="col g2 grow">
        <b className="st-h4">{d.title}</b>
        <span className="st-meta">{d.meta}</span>
      </span>
      {d.none ? null : d.bookable ? (
        <span className="st st-ok">
          <Ic name="check" size={14} />
          {s.placesOpen}
        </span>
      ) : (
        <span className="st">
          <Ic name="full" size={14} />
          {s.full}
        </span>
      )}
    </label>
  );
}
