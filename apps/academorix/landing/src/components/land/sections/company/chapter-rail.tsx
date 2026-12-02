"use client";

/**
 * The About chapters' rail (ACA-2336): the chapters as numbered links, sticky beside them from
 * 1100 px (hidden below, where the hero's index does the job). The chapter nearest the middle of
 * the window is the current one: `aria-current`, a heavier weight and the leaning lime marker, so
 * colour is never the only signal. It starts on chapter 01 and moves only with the reader's own
 * scroll (`util/scroll-spy`, ACA-2816): read from a tall window it once lit the last chapter while
 * the first was in view. One passive scroll listener; no motion of its own.
 */
import { useEffect, useState } from "react";

import { spyIndex, spyLine } from "../../util/scroll-spy";

export function ChapterRail({
  label,
  items,
}: {
  label: string;
  items: readonly { anchor: string; label: string }[];
}) {
  const [current, setCurrent] = useState(items[0]?.anchor ?? "");
  useEffect(() => {
    const els = items
      .map((i) => document.getElementById(i.anchor))
      .filter((el): el is HTMLElement => Boolean(el));
    if (!els.length) return;
    let frame = 0;
    const read = () => {
      frame = 0;
      // a line across the middle of the window: the last chapter that has reached it is the one read
      const at = spyIndex(
        els.map((el) => el.getBoundingClientRect().top),
        spyLine(window.innerHeight, 0.5),
        window.scrollY,
      );
      setCurrent(els[at]!.id);
    };
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(read);
    };
    read();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    return () => {
      if (frame) cancelAnimationFrame(frame);
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
    };
  }, [items]);
  return (
    <nav aria-label={label} className="co-ab-rail">
      <ol>
        {items.map((i, n) => (
          <li key={i.anchor}>
            <a
              aria-current={current === i.anchor ? "location" : undefined}
              className="co-ab-link"
              href={`#${i.anchor}`}
            >
              <b aria-hidden="true">{String(n + 1).padStart(2, "0")}</b>
              {i.label}
            </a>
          </li>
        ))}
      </ol>
    </nav>
  );
}
