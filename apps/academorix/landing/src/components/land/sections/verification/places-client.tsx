"use client";

/**
 * The tabs of "Where each mark shows": the library Tabs (arrow keys, Home and End, roving focus; the
 * page's locale through `SliderLocale`, so the arrows follow right to left) over the three drawn
 * screens, each already drawn on the server (`panes`). Not a carousel: nothing changes without the
 * visitor. A pane fades in (`.vf-pane`, --motion-snap); under reduced motion it simply swaps.
 */
import { Tabs } from "@heroui/react";
import { useEffect, useState, type ReactNode } from "react";

import { SliderLocale } from "#components/land/util/slider-locale";

export function PlacesTabs({
  label,
  panes,
}: {
  /** Accessible name of the tab list. */
  label: string;
  panes: readonly { key: string; label: string; node: ReactNode }[];
}) {
  const [on, setOn] = useState(panes[0]?.key ?? "");
  // The pill is drawn once hydrated (see coach-studio/sport-switch.tsx): until then the CSS paints
  // the selected tab itself.
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const frame = window.requestAnimationFrame(() => setReady(true));
    return () => window.cancelAnimationFrame(frame);
  }, []);
  return (
    <SliderLocale>
      <div className="vf-tabs" data-ready={ready ? "" : undefined}>
        <Tabs className="contents" selectedKey={on} onSelectionChange={(k) => setOn(String(k))}>
          <Tabs.ListContainer className="max-w-full self-start">
            <Tabs.List aria-label={label}>
              {panes.map((p) => (
                <Tabs.Tab key={p.key} id={p.key}>
                  {p.label}
                  {ready ? <Tabs.Indicator /> : null}
                </Tabs.Tab>
              ))}
            </Tabs.List>
          </Tabs.ListContainer>
          {panes.map((p) => (
            <Tabs.Panel
              key={p.key}
              shouldForceMount
              className="vf-pane m-0 p-0"
              hidden={p.key !== on}
              id={p.key}
            >
              {p.node}
            </Tabs.Panel>
          ))}
        </Tabs>
      </div>
    </SliderLocale>
  );
}
