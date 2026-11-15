"use client";

import { ArrowLeft, ArrowRight } from "@gravity-ui/icons";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";

/** The round previous / next button of a rail (every state spelled out). */
export const ROUND_BUTTON =
  "inline-grid size-10 place-items-center rounded-full border border-separator bg-surface text-foreground transition-[background-color,border-color,box-shadow] duration-150 hover:bg-surface-secondary active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus disabled:pointer-events-none disabled:opacity-50 motion-reduce:active:scale-100";

/**
 * A row of cards that scrolls sideways, with previous / next buttons beside the head (board
 * LandHome, the platform rail). The cards are server-rendered and passed in; the buttons scroll
 * by one card and are disabled at either end. Swipe and the keyboard scroll it too.
 */
export function Rail({
  head,
  aside,
  items,
  labels,
}: {
  /** The eyebrow and the title. */
  head: ReactNode;
  /** The lede and the way to the whole platform, beside the head. */
  aside: ReactNode;
  items: { key: string; node: ReactNode }[];
  labels: { list: string; previous: string; next: string };
}) {
  const ref = useRef<HTMLUListElement>(null);
  const [atStart, setAtStart] = useState(true);
  const [atEnd, setAtEnd] = useState(false);

  const measure = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    const x = Math.abs(el.scrollLeft);
    setAtStart(x < 2);
    setAtEnd(x + el.clientWidth >= el.scrollWidth - 2);
  }, []);

  useEffect(() => {
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, [measure]);

  const step = (forward: boolean) => {
    const el = ref.current;
    if (!el) return;
    const card = el.querySelector("li");
    const width = card ? card.getBoundingClientRect().width + 24 : el.clientWidth * 0.8;
    const rtl = getComputedStyle(el).direction === "rtl";
    el.scrollBy({ left: (forward ? 1 : -1) * (rtl ? -1 : 1) * width, behavior: "smooth" });
  };

  return (
    <>
      <div className="hm-head">
        {head}
        <div className="hm-aside">
          {aside}
          <span className="hm-arrs">
            <button
              aria-label={labels.previous}
              className={ROUND_BUTTON}
              disabled={atStart}
              onClick={() => step(false)}
              type="button"
            >
              <ArrowLeft aria-hidden="true" className="size-4 rtl:-scale-x-100" />
            </button>
            <button
              aria-label={labels.next}
              className={ROUND_BUTTON}
              disabled={atEnd}
              onClick={() => step(true)}
              type="button"
            >
              <ArrowRight aria-hidden="true" className="size-4 rtl:-scale-x-100" />
            </button>
          </span>
        </div>
      </div>
      <ul aria-label={labels.list} className="hm-rail" onScroll={measure} ref={ref} tabIndex={0}>
        {items.map((i) => (
          <li key={i.key} className="hm-card">
            {i.node}
          </li>
        ))}
      </ul>
    </>
  );
}
