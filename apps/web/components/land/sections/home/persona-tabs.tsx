"use client";

import { cn } from "@heroui/styles";
import { useId, useRef, useState, type KeyboardEvent, type ReactNode } from "react";

/**
 * "See it as": one tab per person at the academy. Choosing one swaps the words under the tabs and
 * the screen beside them. Words and screens are rendered on the server and passed in; this island
 * only keeps which one is shown. ARIA tabs with automatic activation: arrows (mirrored in
 * right-to-left), Home and End move between them.
 */
export function PersonaTabs({
  label,
  tabs,
  panels,
  shots,
}: {
  label?: string;
  tabs: readonly { key: string; label: string; icon: ReactNode }[];
  panels: readonly ReactNode[];
  shots: readonly ReactNode[];
}) {
  const [index, setIndex] = useState(0);
  const base = useId();
  const refs = useRef<(HTMLButtonElement | null)[]>([]);

  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const n = tabs.length;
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
    <div className="grid items-start gap-x-(--ld-col-gap) gap-y-8 min-[900px]:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
      <div className="flex min-w-0 flex-col gap-5">
        {label ? (
          <p className="ld-label" id={`${base}-label`}>
            {label}
          </p>
        ) : null}
        <div
          aria-labelledby={label ? `${base}-label` : undefined}
          className="home-ptabs"
          role="tablist"
          onKeyDown={onKey}
        >
          {tabs.map((t, i) => (
            <button
              key={t.key}
              ref={(el) => {
                refs.current[i] = el;
              }}
              aria-controls={`${base}-panel-${i}`}
              aria-selected={i === index}
              className="home-ptab"
              id={`${base}-tab-${i}`}
              role="tab"
              tabIndex={i === index ? 0 : -1}
              type="button"
              onClick={() => setIndex(i)}
            >
              {t.icon}
              <span className="truncate">{t.label}</span>
            </button>
          ))}
        </div>
        {panels.map((p, i) => (
          <div
            key={tabs[i]?.key ?? i}
            aria-labelledby={`${base}-tab-${i}`}
            className={cn("flex flex-col items-start gap-4", i !== index && "hidden")}
            hidden={i !== index}
            id={`${base}-panel-${i}`}
            role="tabpanel"
          >
            {p}
          </div>
        ))}
      </div>
      <div className="min-w-0 max-[899px]:order-first">
        {shots.map((s, i) => (
          <div key={tabs[i]?.key ?? i} className={cn(i !== index && "hidden")} hidden={i !== index}>
            {s}
          </div>
        ))}
      </div>
    </div>
  );
}
