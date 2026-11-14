import type { ReactNode } from "react";

import { FILTER_MAX } from "./model";

/*
 * Filters as plain in-page links (sites revamp; the canvas's "plain links, no cookie, no script").
 * A section cannot read the address's query (the route keeps `searchParams` to itself), so each
 * choice is a link to a fragment of this section: `#lf-<section>-<n>`. The stylesheet
 * (styles/v3/51-live.css) hides, inside the same `.st-fl` box, every `.st-fi` item without the
 * class `st-f<n>` while that fragment is the target, and marks the chosen chip. The address keeps
 * the choice (it can be shared, Back undoes it), nothing is stored, and without the stylesheet the
 * whole list simply shows. A choice is only offered when it leaves something to show.
 */

export interface FilterChoice {
  /** 1 to FILTER_MAX, unique within the section. */
  n: number;
  label: string;
  /** A glyph before the words (a sport's pictogram). */
  icon?: ReactNode;
}

export interface FilterGroup {
  /** The group's name ("Age"), also its accessible name. */
  label: string;
  /** The "everything" choice ("Any age"). */
  all: string;
  choices: FilterChoice[];
}

/** The fragment id of a choice; 0 is "everything". */
export const filterId = (sectionId: string, n: number) => `lf-${sectionId}-${n}`;

/** The classes an item carries for the choices it matches (`st-fi st-f2 st-f6`). */
export const filterClasses = (ns: readonly number[]) =>
  ["st-fi", ...ns.filter((n) => n >= 1 && n <= FILTER_MAX).map((n) => `st-f${n}`)].join(" ");

/** The targets and the chip rows. Draws nothing when no group has a choice. */
export function FilterBar({ sectionId, groups }: { sectionId: string; groups: FilterGroup[] }) {
  const shown = groups
    .map((g) => ({ ...g, choices: g.choices.filter((c) => c.n >= 1 && c.n <= FILTER_MAX) }))
    .filter((g) => g.choices.length > 0);
  if (!shown.length) return null;
  const ns = [0, ...shown.flatMap((g) => g.choices.map((c) => c.n))];
  return (
    <>
      {ns.map((n) => (
        <span className={`st-ft st-ft${n}`} id={filterId(sectionId, n)} key={n} />
      ))}
      <div className="st-filterbar">
        {shown.map((g) => (
          <div aria-label={g.label} className="st-filters" key={g.label} role="group">
            <span aria-hidden="true" className="st-filters-l">
              {g.label}
            </span>
            <a className="chip st-fc0" href={`#${filterId(sectionId, 0)}`}>
              {g.all}
            </a>
            {g.choices.map((c) => (
              <a className={`chip st-fc${c.n}`} href={`#${filterId(sectionId, c.n)}`} key={c.n}>
                {c.icon}
                {c.label}
              </a>
            ))}
          </div>
        ))}
      </div>
    </>
  );
}
