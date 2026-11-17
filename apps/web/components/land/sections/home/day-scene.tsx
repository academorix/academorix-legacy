"use client";

import { cn } from "@heroui/styles";
import { type ReactNode, useEffect, useRef, useState } from "react";

/** One step of the busiest hour: which card of the scene it lifts, its time and its word. */
export type DaySceneStep = { key: "kiosk" | "console" | "phone"; time: string; label: string };

/** How long a step holds (PAGE-TYPES 13: the time rail steps every 3.5 s). */
const HOLD_MS = 3500;

/**
 * The time rail under "A day at the academy" scene (PAGE-TYPES 13): 16:58 Kiosk, 17:02 Register,
 * 18:05 Pickup. Every 3.5 s the next step lifts its card and marks the rail; it waits while the
 * scene is off screen or the tab is hidden, never starts under reduced motion, and stops for good
 * when the visitor presses a step. The scene itself (server markup) is passed in as `children` and
 * reads `data-step` on the wrapper (styles/land/home.css lifts the matching card).
 */
export function DayScene({
  steps,
  label,
  children,
}: {
  steps: readonly DaySceneStep[];
  label: string;
  children: ReactNode;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState(-1);
  const [auto, setAuto] = useState(true);
  const [seen, setSeen] = useState(false);
  const [hidden, setHidden] = useState(false);
  const [reduced, setReduced] = useState(true);
  const [lap, setLap] = useState(0);

  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const sync = () => setReduced(mq.matches);
    sync();
    mq.addEventListener("change", sync);
    const vis = () => setHidden(document.hidden);
    vis();
    document.addEventListener("visibilitychange", vis);
    const io = new IntersectionObserver((es) => setSeen(es[0]?.isIntersecting ?? false), {
      threshold: 0.4,
    });
    if (box.current) io.observe(box.current);
    return () => {
      mq.removeEventListener("change", sync);
      document.removeEventListener("visibilitychange", vis);
      io.disconnect();
    };
  }, []);

  // The first step is marked as soon as the scene is seen; the rail then moves on by itself.
  useEffect(() => {
    if (seen && active < 0) setActive(0);
  }, [seen, active]);

  const running = auto && seen && !hidden && !reduced && steps.length > 1 && active >= 0;
  useEffect(() => {
    if (!running) return;
    const t = window.setTimeout(() => {
      setActive((i) => (i + 1) % steps.length);
      setLap((n) => n + 1);
    }, HOLD_MS);
    return () => window.clearTimeout(t);
  }, [running, active, steps.length]);

  const current = active >= 0 ? steps[active] : undefined;
  return (
    <div className="hd-live" data-step={current?.key} ref={box}>
      {children}
      <ol aria-label={label} className="hd-rail">
        {steps.map((s, i) => (
          <li key={s.key}>
            <button
              aria-pressed={i === active}
              className={cn("hd-rail-b ld-press", i === active && "on")}
              onClick={() => {
                setAuto(false);
                setActive(i);
              }}
              type="button"
            >
              <b dir="ltr">{s.time}</b>
              <span>{s.label}</span>
              {i === active ? (
                <i
                  aria-hidden="true"
                  data-run={running ? "" : undefined}
                  key={`${lap}-${running}`}
                />
              ) : null}
            </button>
          </li>
        ))}
      </ol>
    </div>
  );
}
