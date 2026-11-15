"use client";

/**
 * The hero's sport switch (board LandCoachStudioLayersP1: Football, Basketball, Volleyball …): a
 * radio group of chips; a press shows that sport's stack, already drawn on the server (`panes`), and
 * hides the others. The switch is instant: no entrance or eased motion (owner, 15 Nov: motion comes
 * later, in one pass). Every pane keeps the same box, so nothing moves around it.
 */
import { Check } from "@gravity-ui/icons";
import { cn } from "@heroui/styles";
import { useRef, useState, type KeyboardEvent, type ReactNode } from "react";

export function SportSwitch({
  sports,
  label,
  initial,
  panes,
}: {
  sports: readonly { key: string; label: string }[];
  /** Accessible name of the group. */
  label: string;
  initial: string;
  panes: readonly { key: string; node: ReactNode }[];
}) {
  const [on, setOn] = useState(initial);
  const refs = useRef<(HTMLButtonElement | null)[]>([]);

  const move = (e: KeyboardEvent<HTMLButtonElement>, i: number) => {
    const rtl = getComputedStyle(e.currentTarget).direction === "rtl";
    const fwd = rtl ? "ArrowLeft" : "ArrowRight";
    const back = rtl ? "ArrowRight" : "ArrowLeft";
    let j = -1;
    if (e.key === fwd || e.key === "ArrowDown") j = (i + 1) % sports.length;
    else if (e.key === back || e.key === "ArrowUp") j = (i - 1 + sports.length) % sports.length;
    else if (e.key === "Home") j = 0;
    else if (e.key === "End") j = sports.length - 1;
    if (j < 0) return;
    e.preventDefault();
    setOn(sports[j]!.key);
    refs.current[j]?.focus();
  };

  return (
    <>
      <div aria-label={label} className="csl-sports" role="radiogroup">
        {sports.map((s, i) => {
          const checked = s.key === on;
          return (
            <button
              key={s.key}
              ref={(el) => {
                refs.current[i] = el;
              }}
              aria-checked={checked}
              className={cn(
                "csl-sp transition-[background-color,color,box-shadow] duration-(--motion-quick)",
                "hover:not-aria-checked:bg-surface-secondary hover:not-aria-checked:text-foreground",
                "active:not-aria-checked:bg-surface-tertiary active:scale-(--press-scale) motion-reduce:active:scale-100",
                "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus",
              )}
              onClick={() => setOn(s.key)}
              onKeyDown={(e) => move(e, i)}
              role="radio"
              tabIndex={checked ? 0 : -1}
              type="button"
            >
              {checked ? <Check aria-hidden="true" /> : null}
              {s.label}
            </button>
          );
        })}
      </div>
      <div className="csl-panes">
        {panes.map((p) => (
          <div key={p.key} className="csl-pane" hidden={p.key !== on}>
            {p.node}
          </div>
        ))}
      </div>
    </>
  );
}
