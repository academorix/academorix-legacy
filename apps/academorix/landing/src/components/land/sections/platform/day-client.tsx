"use client";

/**
 * The day's tabs (`platformDay`, ACA-2306): the page's ONE auto-advancing showcase, under the
 * carousel rules of apps/academorix/help/src/internal/standards/ui.md 5g.11. The library Tabs name the moments of the day (arrow
 * keys move between them, Home and End jump); the panels are drawn on the server and handed in.
 *
 * - It moves on every 6 s through the shared in-view rule (`useDemoInView` + `useLoop`,
 *   src/components/land/kit/in-view.ts): it pauses on hover, on keyboard focus, in a hidden tab and off
 *   screen, and a new visit starts again from where it is.
 * - The progress line in the selected tab (`TabProgress`) shows the wait. It is restarted together
 *   with the loop's own wait (each resume starts a full 6 s), so the line and the move never drift.
 * - Every panel is mounted and stacked in one cell, so the box keeps the tallest panel's height and
 *   changing tabs never moves the page.
 * - Under reduced motion (and before hydration) it stays on the first tab with manual tabs only.
 * - A moment's detail (`kit/example-region`, ACA-2302) opens in a popover outside the box in the page:
 *   the focus inside it still holds the showcase (React's focus events reach the box through the
 *   portal), so the panel never moves away from an open detail.
 */
import { Tabs } from "@heroui/react";
import { useRef, useState, type ReactNode } from "react";
import type { Key } from "react-aria-components";

import { useDemoInView, useLoop } from "#components/land/kit/in-view";
import { TabProgress, tabProgressState } from "#components/land/util/tab-progress";

/** How long a moment of the day holds before the showcase moves on (5g.11: 5 to 7 s). */
const HOLD_MS = 6000;

export interface DayTab {
  key: string;
  /** "16:30". */
  time: string;
  /** "Schedule and attendance". */
  label: string;
}

export function DayTabs({
  label,
  tabs,
  panels,
  also,
}: {
  /** The tab list's accessible name. */
  label: string;
  tabs: readonly DayTab[];
  /** One server-drawn panel per tab, in the same order. */
  panels: readonly ReactNode[];
  /** The foot row under the panels (the area's other capabilities). */
  also?: ReactNode;
}) {
  const box = useRef<HTMLDivElement>(null);
  const demo = useDemoInView(box);
  // the focus in a portal of the box (a moment's open detail) holds it too
  const [inside, setInside] = useState(false);
  const running = demo.running && !inside;
  const [index, setIndex] = useState(0);
  const count = tabs.length;

  // The loop's wait restarts in full on every resume (useLoop); the progress line restarts with it.
  // Adjusting state during render is React's own pattern for state derived from a changing input.
  const [resume, setResume] = useState({ running: false, n: 0 });
  if (resume.running !== running) {
    setResume({ running, n: running ? resume.n + 1 : resume.n });
  }

  useLoop(
    { ...demo, running },
    {
      every: HOLD_MS,
      // the progress line is the first visible change, from the start; the move comes after a full hold
      first: HOLD_MS,
      onStep: () => setIndex((i) => (i + 1) % count),
    },
  );

  const current = tabs[index] ?? tabs[0];
  if (!current) return null;
  const auto = !demo.reduced && count > 1;

  return (
    <div
      ref={box}
      className="pf-day"
      onBlur={(e) => {
        if (!(e.relatedTarget instanceof Node && box.current?.contains(e.relatedTarget)))
          setInside(false);
      }}
      onFocus={() => setInside(true)}
    >
      <Tabs
        className="pf-day-tabs"
        selectedKey={current.key}
        onSelectionChange={(k: Key) => {
          const i = tabs.findIndex((t) => t.key === k);
          if (i >= 0) setIndex(i);
        }}
      >
        <Tabs.ListContainer className="pf-day-lc">
          <Tabs.List aria-label={label} className="pf-day-list">
            {tabs.map((t, i) => (
              <Tabs.Tab key={t.key} className="pf-day-tab" id={t.key}>
                <span className="pf-day-t">{t.time}</span>
                <span className="pf-day-w">{t.label}</span>
                {auto ? (
                  <TabProgress
                    key={`${t.key}-${index}-${resume.n}`}
                    holdMs={HOLD_MS}
                    run={running}
                    state={tabProgressState(i, index)}
                  />
                ) : null}
              </Tabs.Tab>
            ))}
          </Tabs.List>
        </Tabs.ListContainer>
        <div className="pf-day-panels">
          {tabs.map((t, i) => (
            <Tabs.Panel key={t.key} shouldForceMount className="pf-day-panel" id={t.key}>
              {panels[i]}
            </Tabs.Panel>
          ))}
        </div>
      </Tabs>
      {also}
    </div>
  );
}
