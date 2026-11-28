"use client";

import { Tabs } from "@heroui/react";
import { cn } from "@heroui/styles";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { TabPanel } from "react-aria-components";

import { useDemoInView } from "../../kit/in-view";
import { SliderLocale } from "../../util/slider-locale";
import { TabProgress, tabProgressState } from "../../util/tab-progress";

/** One step of the busiest hour: which frame of the scene it brings forward, its time and its word. */
export type DaySceneStep = { key: "kiosk" | "console" | "phone"; time: string; label: string };

/** How long a step holds: ui.md 5g.11, a showcase changes every 5 to 7 s (follow-up 46; PAGE-TYPES 13 said 3.5 s). */
export const HOLD_MS = 5000;

/**
 * Whether the rail moves by itself: only while the visitor has not chosen a step, never under
 * reduced motion (ui.md 5g.11 "Carousels": the first step with manual tabs only), and only once the
 * scene has been seen (`active` is -1 before that).
 */
export function railLoops(auto: boolean, reduced: boolean, count: number, active: number): boolean {
  return auto && !reduced && count > 1 && active >= 0;
}

/** The step after `active`, back to the first after the last. */
export const nextStep = (active: number, count: number) => (active + 1) % count;

/**
 * One frame of the scene as the panel of its step (ui.md 5g.11 "Step scenes"): always drawn, so the
 * scene keeps its composition, but only the selected step's frame is its tabpanel; the others are
 * `inert` (out of the tab order and hidden from assistive technology) and dimmed by
 * styles/land/home.css (`.hd-step[data-inert]`). A react-aria panel inside the library Tabs, which
 * gives it the tabpanel role, its name from the tab and `aria-controls` from the tab.
 */
export function DayStep({
  id,
  className,
  children,
}: {
  id: DaySceneStep["key"];
  className: string;
  children: ReactNode;
}) {
  return (
    <TabPanel shouldForceMount className={cn("hd-step", className)} id={id}>
      {children}
    </TabPanel>
  );
}

/**
 * The busiest hour as a step scene (PAGE-TYPES 13; ui.md 5g.11 "Step scenes"): the time rail
 * (16:58 Kiosk, 17:02 Register, 18:05 Pickup) is a real tablist (the library Tabs: arrow keys, Home
 * and End, roving tabindex, `aria-selected`), and each frame of the scene is its step's panel
 * (`DayStep`). The selected step's frame comes forward and the other two dim, so pressing a step or
 * the rail moving on changes what is shown, not only the highlight.
 *
 * A looped product demo on the kit's in-view rule (`useDemoInView`, ui.md 5g.11 "In view"): when
 * the scene comes into view the first step's progress line starts to fill; every 5 s the next step
 * comes forward, and after the last one the rail starts again at the first. It waits while the
 * scene is off screen, the tab is hidden, a mouse rests over it or focus is inside it; coming back
 * into view starts the round again at the first step. It stops for good when the visitor presses a
 * step. Under reduced motion it never moves: the first step is forward and the tabs are manual.
 */
export function DayScene({
  steps,
  label,
  children,
}: {
  steps: readonly DaySceneStep[];
  label: string;
  /** The scene (server markup) holding one `DayStep` per step. */
  children: ReactNode;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState(-1);
  /** False once the visitor chose a step: the rail then never moves by itself again. */
  const [auto, setAuto] = useState(true);
  const demo = useDemoInView(box);
  const { entered, reduced, round, running: moving, markChange } = demo;

  // The first step is marked as soon as the scene is seen; a new round (the scene came back into
  // view) starts again at the first step while the rail still moves by itself.
  const [roundShown, setRoundShown] = useState(round);
  if (round !== roundShown) {
    setRoundShown(round);
    if (auto || active < 0) setActive(0);
  }
  if (entered && active < 0) setActive(0);

  // The progress line starting at the start of a round is the demo's first visible change.
  useEffect(() => {
    if (moving && active >= 0) markChange();
  }, [moving, active, markChange]);

  // Each step carries a progress line that fills over HOLD_MS while the rail may move; when it ends
  // the next step comes forward (the line and the move are one event, so they never drift apart).
  const looping = railLoops(auto, reduced, steps.length, active);
  const running = looping && moving;
  const selected = (steps[Math.max(active, 0)] ?? steps[0])?.key;

  return (
    <div ref={box} className="hd-live" data-step={selected}>
      <SliderLocale>
        <Tabs
          selectedKey={selected}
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
                  {looping ? (
                    <TabProgress
                      // a new round fills the line again from empty
                      key={round}
                      holdMs={HOLD_MS}
                      run={running}
                      state={tabProgressState(i, active)}
                      onDone={() => setActive(nextStep(active, steps.length))}
                    />
                  ) : null}
                  <Tabs.Indicator />
                </Tabs.Tab>
              ))}
            </Tabs.List>
          </Tabs.ListContainer>
          {/* The rail comes first in reading order (tablist, then its panels); under the scene on wide screens (CSS order). */}
          {children}
        </Tabs>
      </SliderLocale>
    </div>
  );
}
