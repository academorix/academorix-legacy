"use client";

/**
 * CountUp: a number that counts to its value when it meets the in-view rule (ui.md 5g.11 "Kit",
 * ACA-2385), once per page view, over two sweeps (COUNT_UP_MS) on --ease-burst.
 *
 * - The HTML holds the real value (search, copy and screen readers read it once); the count is drawn
 *   over a hidden copy that holds the final width, so nothing beside it jiggles.
 * - A number already in the first window when the page goes live stays put (it was painted settled);
 *   one below the fold starts at `from` and counts on arrival.
 * - Money: pass integer minor units and a `format` built on `formatMoney`; the count stays on whole
 *   minor units (`decimals` 0). Never a typed price.
 * - Reduced motion, the server and no script: the value at once.
 *
 *   <CountUp value={1240} format={(n) => nf.format(n)} />
 */
import { useEffect, useRef, useState, type ElementType } from "react";

import { rectInFirstView } from "./enter-client";
import { useDemoInView } from "./in-view";
import { countValue } from "./motion-kit-core";
import { COUNT_UP_MS } from "./motion-tokens";

export function CountUp({
  value,
  from = 0,
  decimals = 0,
  format = String,
  as: Tag = "span",
  className,
  ms = COUNT_UP_MS,
}: {
  value: number;
  from?: number;
  decimals?: number;
  /** How a value reads (locale digits, a currency through formatMoney, a % sign). */
  format?: (n: number) => string;
  as?: ElementType;
  className?: string;
  /** The run (ms); the tokens' two sweeps by default. */
  ms?: number;
}) {
  const ref = useRef<HTMLElement>(null);
  const demo = useDemoInView(ref, { hold: false });
  /** null: the value, untouched (server, first window, reduced motion, done). */
  const [shown, setShown] = useState<number | null>(null);
  const armed = useRef(false);
  const played = useRef(false);

  useEffect(() => {
    const el = ref.current;
    if (!el || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    if (rectInFirstView(el.getBoundingClientRect())) return;
    armed.current = true;
    setShown(from);
  }, [from]);

  const { entered, reduced, markChange } = demo;
  useEffect(() => {
    if (!entered || played.current || !armed.current) return;
    if (reduced) {
      // oxlint-disable-next-line react/set-state-in-effect -- reduced motion is known only after mount; the count shows its final value at once
      setShown(null);
      return;
    }
    played.current = true;
    markChange();
    let raf = 0;
    let t0 = 0;
    let done = false;
    const frame = (now: number) => {
      if (!t0) t0 = now;
      const p = Math.min(1, (now - t0) / ms);
      done = p >= 1;
      setShown(done ? null : countValue(from, value, p, decimals));
      if (!done) raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(raf);
      // a run cut short (a change of value, a re-run of the effect) plays again from the start
      if (!done) played.current = false;
    };
  }, [entered, reduced, markChange, from, value, decimals, ms]);

  const final = format(value);
  return (
    <Tag className={className ? `mk-count ${className}` : "mk-count"} ref={ref}>
      <span className="mk-count-full">{final}</span>
      <span aria-hidden="true" className="mk-count-shown">
        {shown === null ? final : format(shown)}
      </span>
    </Tag>
  );
}
