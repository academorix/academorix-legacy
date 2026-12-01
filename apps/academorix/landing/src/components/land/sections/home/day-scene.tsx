"use client";

import { Tabs } from "@heroui/react";
import { type ReactNode, useEffect, useRef, useState } from "react";

import { useDemoInView } from "#components/land/kit/in-view";
import { SliderLocale } from "#components/land/util/slider-locale";
import { TabProgress, tabProgressState } from "#components/land/util/tab-progress";

/** One step of the busiest hour: which card of the scene it lifts, its time and its word. */
export type DaySceneStep = { key: "kiosk" | "console" | "phone"; time: string; label: string };

/** How long a step holds: ui.md 5g.11, a showcase changes every 5 to 7 s (follow-up 46; PAGE-TYPES 13 said 3.5 s). */
const HOLD_MS = 5000;

/**
 * The time rail under "A day at the academy" scene (PAGE-TYPES 13): 16:58 Kiosk, 17:02 Register,
 * 18:05 Pickup (the library Tabs). A looped product demo on the kit's in-view rule (`useDemoInView`,
 * ui.md 5g.11 "In view", ACA-2385): when the scene comes into view the first step lifts its card at
 * once and its progress line starts to fill; every 5 s the next step lifts its card, and after the
 * last one the rail starts again at the first. It waits while the scene is off screen, the tab is
 * hidden, a mouse rests over it or focus is inside it; coming back into view starts the round again
 * at the first step. It stops for good when the visitor presses a step. Under reduced motion it
 * never moves: the first step's card is lifted and no progress line shows. The scene itself (server
 * markup) is passed in as `children` and reads `data-step` on the wrapper (src/styles/land/home.css
 * lifts the matching card).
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

  // The card lifted at the start of a round is the demo's first visible change (the motion check).
  useEffect(() => {
    if (moving && active >= 0) markChange();
  }, [moving, active, markChange]);

  // Each step carries a progress line that fills over HOLD_MS while the rail may move; when it ends the
  // next step lifts its card (the line and the move are one event, so they never drift apart).
  const looping = auto && !reduced && steps.length > 1 && active >= 0;
  const running = looping && moving;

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
                  {looping ? (
                    <TabProgress
                      // a new round fills the line again from empty
                      key={round}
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
