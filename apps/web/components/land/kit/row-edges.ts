/**
 * Which ends of a sideways row have more to see, for the edge fade (the kit rail's rule, ui.md 5g.2
 * "Timeline row"): an IntersectionObserver on the row's first and last item, rooted on the row. It
 * reads where the row is scrolled, never a layout value in a scroll handler, and starts nothing; the
 * caller sets `data-more-start` / `data-more-end` and the CSS fades that side. Both ends start as
 * "nothing more" (a row that fits shows no fade), the same on the server.
 */
import { useEffect, useState, type RefObject } from "react";

import { nextEdges, type RailEdges } from "./rail-edges";

/** "More to see" at each end: the inverse of the rail's "at this end". */
export interface RowMore {
  start: boolean;
  end: boolean;
}

const FITS: RailEdges = { start: true, end: true };

export function useRowEdges(row: RefObject<HTMLElement | null>, itemSelector: string): RowMore {
  const [at, setAt] = useState<RailEdges>(FITS);
  useEffect(() => {
    const el = row.current;
    const items = el?.querySelectorAll<HTMLElement>(itemSelector);
    const first = items?.[0];
    const last = items?.[items.length - 1];
    if (!el || !first || !last || typeof IntersectionObserver === "undefined") return;
    let atStart = true;
    let atEnd = true;
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          const whole = e.intersectionRatio >= 0.98;
          if (e.target === first) atStart = whole;
          if (e.target === last) atEnd = whole;
        }
        setAt((cur) => nextEdges(cur, atStart, atEnd));
      },
      { root: el, threshold: [0, 0.5, 0.98, 1] },
    );
    io.observe(first);
    if (last !== first) io.observe(last);
    return () => io.disconnect();
  }, [row, itemSelector]);
  return { start: !at.start, end: !at.end };
}
