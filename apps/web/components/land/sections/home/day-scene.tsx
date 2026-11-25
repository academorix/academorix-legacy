"use client";

import { Tabs } from "@heroui/react";
import { type ReactNode, useEffect, useRef, useState } from "react";

import { SliderLocale } from "../../util/slider-locale";
import { TabProgress, tabProgressState } from "../../util/tab-progress";

/** One step of the busiest hour: which card of the scene it lifts, its time and its word. */
export type DaySceneStep = { key: "kiosk" | "console" | "phone"; time: string; label: string };

/** How long a step holds: ui.md 5g.11, a showcase changes every 5 to 7 s (follow-up 46; PAGE-TYPES 13 said 3.5 s). */
const HOLD_MS = 5000;

/**
 * The time rail under "A day at the academy" scene (PAGE-TYPES 13): 16:58 Kiosk, 17:02 Register,
 * 18:05 Pickup (the library Tabs). Every 5 s the next step lifts its card and marks the rail (a progress line in each step shows the wait); it
 * waits while the scene is off screen, the tab is hidden, a mouse rests over it or keyboard focus is inside it
 * (ui.md 5g.11), never starts under reduced motion, and stops for good when the visitor presses a step. The scene itself (server markup) is passed in as `children` and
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
  const [hover, setHover] = useState(false);
  const [focus, setFocus] = useState(false);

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
    const el = box.current;
    if (el) io.observe(el);
    // A mouse resting over the scene and keyboard focus inside it hold the rail (a click focuses a tab
    // too, and is a choice, so only :focus-visible counts).
    const enter = (e: PointerEvent) => e.pointerType === "mouse" && setHover(true);
    const leave = () => setHover(false);
    const fin = () => setFocus(Boolean(el?.querySelector(":focus-visible")));
    const fout = () => requestAnimationFrame(fin);
    el?.addEventListener("pointerenter", enter);
    el?.addEventListener("pointerleave", leave);
    el?.addEventListener("focusin", fin);
    el?.addEventListener("focusout", fout);
    return () => {
      el?.removeEventListener("pointerenter", enter);
      el?.removeEventListener("pointerleave", leave);
      el?.removeEventListener("focusin", fin);
      el?.removeEventListener("focusout", fout);
      mq.removeEventListener("change", sync);
      document.removeEventListener("visibilitychange", vis);
      io.disconnect();
    };
  }, []);

  // The first step is marked as soon as the scene is seen; the rail then moves on by itself.
  if (seen && active < 0) setActive(0);

  // Each step carries a progress line that fills over HOLD_MS while the rail may move; when it ends the
  // next step lifts its card (the line and the move are one event, so they never drift apart).
  const running =
    auto && seen && !hidden && !hover && !focus && !reduced && steps.length > 1 && active >= 0;

  const current = active >= 0 ? steps[active] : undefined;
  return (
    <div className="hd-live" data-step={current?.key} ref={box}>
      {children}
      <SliderLocale>
        <Tabs
          selectedKey={(steps[Math.max(active, 0)] ?? steps[0])?.key}
          onSelectionChange={(k) => {
            setAuto(false);
            setActive(steps.findIndex((s) => s.key === k));
          }}
        >
          <Tabs.ListContainer className="max-w-full self-center">
            <Tabs.List aria-label={label}>
              {steps.map((s, i) => (
                <Tabs.Tab
                  key={s.key}
                  className="gap-2.5"
                  id={s.key}
                  onPress={() => {
                    // Pressing the lit step counts too (no selection change fires for it).
                    setAuto(false);
                    setActive(i);
                  }}
                >
                  <b dir="ltr">{s.time}</b>
                  <span>{s.label}</span>
                  {auto && !reduced && active >= 0 && steps.length > 1 ? (
                    <TabProgress
                      holdMs={HOLD_MS}
                      run={running}
                      state={tabProgressState(i, active)}
                      onDone={() => setActive((active + 1) % steps.length)}
                    />
                  ) : null}
                  <Tabs.Indicator />
                </Tabs.Tab>
              ))}
            </Tabs.List>
          </Tabs.ListContainer>
          {/* The lit tab names its panel (aria-controls); the steps have none, so each is an empty one. */}
          {steps.map((s) => (
            <Tabs.Panel key={s.key} className="hidden" id={s.key}>
              {null}
            </Tabs.Panel>
          ))}
        </Tabs>
      </SliderLocale>
    </div>
  );
}
