"use client";

/**
 * The hero's sport switch (board LandCoachStudioLayersP1: Football, Basketball, Volleyball …): a
 * radio group of chips; a press shows that sport's stack, already drawn on the server (`panes`), and
 * hides the others. Every pane keeps the same box, so nothing moves around it.
 *
 * Motion (PAGE-TYPES 8): the switch is a live moment. While the page's motion script marks it
 * `data-live` (it is the part most in view and the tab is visible) it steps to the next sport every
 * 4 s, so the stage plays through the surfaces one after another (each opens its stack as it
 * appears); the first press, key or touch from the visitor stops it for good (hover or focus pauses it). Under reduced motion
 * the script never marks it, so the picked sport simply stays.
 */
import { Check } from "@gravity-ui/icons";
import { cn } from "@heroui/styles";
import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";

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
  const box = useRef<HTMLDivElement>(null);
  const picked = useRef(false);
  const keys = sports.map((s) => s.key).join("|");

  // The live moment: step through the sports while the box is `data-live`; stop when picked.
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const order = keys.split("|");
    let timer = 0;
    const sync = () => {
      window.clearInterval(timer);
      timer = 0;
      if (picked.current || !el.hasAttribute("data-live")) return;
      timer = window.setInterval(() => {
        // Never while the visitor is pointing at it or has the keyboard in it.
        if (el.matches(":hover, :focus-within")) return;
        setOn((cur) => order[(order.indexOf(cur) + 1) % order.length] ?? cur);
      }, 4000);
    };
    const watch = new MutationObserver(sync);
    watch.observe(el, { attributes: true, attributeFilter: ["data-live"] });
    sync();
    return () => {
      watch.disconnect();
      window.clearInterval(timer);
    };
  }, [keys]);

  const pick = (key: string) => {
    picked.current = true;
    setOn(key);
  };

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
    pick(sports[j]!.key);
    refs.current[j]?.focus();
  };

  return (
    <div ref={box} className="csl-switch" data-motion="live">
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
              onClick={() => pick(s.key)}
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
    </div>
  );
}
