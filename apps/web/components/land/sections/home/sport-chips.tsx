"use client";

import { cn } from "@heroui/styles";
import { useId, useRef, useState, type KeyboardEvent, type ReactNode } from "react";

/**
 * The sport switcher's row: the words with the sport chips on one side, the chosen sport's card on
 * the other. Words and cards are rendered on the server and passed in; this island keeps which
 * card is shown. ARIA tabs (arrows mirror in right-to-left; Home and End jump to the ends).
 */
export function SportChips({
  label,
  chips,
  cards,
  head,
  after,
}: {
  /** Accessible name of the chip list ("Choose a sport"). */
  label: string;
  chips: readonly { key: string; label: string }[];
  cards: readonly ReactNode[];
  /** Above the chips: eyebrow, title, words. */
  head: ReactNode;
  /** Under the chips: the link. */
  after?: ReactNode;
}) {
  const [index, setIndex] = useState(0);
  const base = useId();
  const refs = useRef<(HTMLButtonElement | null)[]>([]);

  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const n = chips.length;
    const rtl = getComputedStyle(e.currentTarget).direction === "rtl";
    let next = index;
    if (e.key === (rtl ? "ArrowLeft" : "ArrowRight") || e.key === "ArrowDown")
      next = (index + 1) % n;
    else if (e.key === (rtl ? "ArrowRight" : "ArrowLeft") || e.key === "ArrowUp")
      next = (index - 1 + n) % n;
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = n - 1;
    else return;
    e.preventDefault();
    setIndex(next);
    refs.current[next]?.focus();
  };

  return (
    <div className="ld-frow">
      <div className="ld-ftext">
        {head}
        <div aria-label={label} className="flex flex-wrap gap-2" role="tablist" onKeyDown={onKey}>
          {chips.map((c, i) => (
            <button
              key={c.key}
              ref={(el) => {
                refs.current[i] = el;
              }}
              aria-controls={`${base}-card`}
              aria-selected={i === index}
              className="home-chip"
              id={`${base}-chip-${i}`}
              role="tab"
              tabIndex={i === index ? 0 : -1}
              type="button"
              onClick={() => setIndex(i)}
            >
              {c.label}
            </button>
          ))}
        </div>
        {after}
      </div>
      <div
        aria-labelledby={`${base}-chip-${index}`}
        className="home-sport-card"
        id={`${base}-card`}
        role="tabpanel"
      >
        {cards.map((card, i) => (
          <div
            key={chips[i]?.key ?? i}
            className={cn(i !== index && "hidden")}
            hidden={i !== index}
          >
            {card}
          </div>
        ))}
      </div>
    </div>
  );
}
