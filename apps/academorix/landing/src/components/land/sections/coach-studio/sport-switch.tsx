"use client";

/**
 * The hero's sport switch (board LandCoachStudioLayersP1: Football, Basketball, Volleyball …): the
 * library Tabs (arrow keys, Home and End come from it); a press shows that sport's stack, already
 * drawn on the server (`panes`), and hides the others. Every pane keeps the same box, so nothing
 * moves around it.
 *
 * Scroll (owner, 16 Nov): chips and stage sit in one pinned box (`.csl-scrub-pin`, the Tabs root)
 * inside a tall track (`.csl-scrub`); the page's scroll writes `--sp` on the track (`useScrollScrub`) and the stacks open
 * from one combined board into their seven layers as it grows (`src/styles/land/coach-studio.css`). The
 * track, the pin and `--sp` outlive a sport change, so picking a sport swaps the surface and the
 * scroll position stays where it is. `rest` is what follows the pinned part (the phone's legend).
 *
 * Motion (PAGE-TYPES 8, ui.md 5g.11 "In view", ACA-2385): the switch is a looped product demo on
 * the kit's one in-view rule (`useDemoInView`, `useLoop`). While it is on screen and the tab is
 * visible it steps to the next sport 1.2 s after it comes into view and then every 4 s, so the stage
 * plays through the surfaces one after another (each opens its stack as it appears); hover or focus
 * pauses it, coming back into view starts a new round, and the first press, key or touch from the
 * visitor stops it for good. Under reduced motion it never steps, so the picked sport simply stays.
 * `data-motion="live"` stays for the CSS of the pane that appears (`src/styles/land/coach-studio.css`).
 *
 * Scroll hold (ACA-2986): a press on a sport must leave the page exactly where it was (the nightly
 * landing e2e moved 71 px). The switch notes `window.scrollY` when the visitor's press or key arrives
 * (capture phase, before anything focuses or scrolls) and, once the new sport is drawn, puts the page
 * back if the browser moved it (scroll anchoring over the swapped panes, or a focus scroll). The track
 * also opts out of scroll anchoring (`overflow-anchor: none`, `src/styles/land/coach-studio.css`), as
 * its panes are swapped on purpose and the pin's own sticky box is what holds the place. Instant, so
 * it is not motion: it needs no reduced-motion branch, and the scrub value follows the scroll.
 *
 * Phone (ui.md "Phone width: no floating menus", L21, ACA-1714): below 768 px seven sport labels
 * do not fit one row, so the same sports are one picker (`../phone-switch`): a 44 px trigger
 * showing the sport on stage, opening the library bottom sheet. Both are on the server's page and
 * CSS shows one, so nothing swaps after hydration. Opening the sheet is the visitor's first press,
 * so the loop stops before the sheet shows and never changes the list under their finger.
 */
import { Tabs } from "@heroui/react";
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";

import { useDemoInView, useLoop } from "../../kit/in-view";
import { useScrollScrub } from "../../kit/scroll-scrub";
import { PHONE_HIDE, PhoneSwitch } from "../phone-switch";
import { SliderLocale } from "../../util/slider-locale";

/** How long a noted scroll position stays good for the press that noted it (ms). */
const HOLD_MS = 1000;

export function SportSwitch({
  sports,
  label,
  closeLabel,
  initial,
  panes,
  rest,
}: {
  sports: readonly { key: string; label: string }[];
  /** Accessible name of the group. */
  label: string;
  /** Accessible name of the phone sheet's close button ("Close"). */
  closeLabel: string;
  initial: string;
  panes: readonly { key: string; node: ReactNode }[];
  /** Per sport, shown under the pinned part for the picked sport. */
  rest?: readonly { key: string; node: ReactNode }[];
}) {
  const [on, setOn] = useState(initial);
  // The pill (Tabs.Indicator) is drawn only once the page is hydrated: the library hands an
  // indicator over from the instance it replaced, and at hydration the server's tab list is
  // replaced as a whole, so the new pill slid in from (in dev, stayed at) the old one's place, 40 px
  // left of a tab that is not the first. Until then the CSS paints the selected tab itself.
  const [ready, setReady] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const track = useRef<HTMLDivElement>(null);
  const picked = useRef(false);
  /** The scroll position when the visitor's press or key arrived, and when (ms). */
  const hold = useRef<{ y: number; at: number } | null>(null);
  const keys = sports.map((s) => s.key).join("|");

  useScrollScrub(track);

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => setReady(true));
    return () => window.cancelAnimationFrame(frame);
  }, []);

  // The looped demo: step through the sports while the switch is on screen; stop when picked.
  const demo = useDemoInView(box);
  useLoop(demo, {
    every: 4000,
    onStep: () => {
      if (picked.current) return;
      const order = keys.split("|");
      setOn((cur) => order[(order.indexOf(cur) + 1) % order.length] ?? cur);
    },
  });

  // Hold the page where it is across a swap of the panes (ACA-2986): restore it after the new
  // sport is drawn, now and over the next two frames (a focus scroll can land after the commit).
  useLayoutEffect(() => {
    const held = hold.current;
    hold.current = null;
    // only this press's position: a note older than a second is a stale one (a press that picked
    // nothing new), and the looped demo's own steps hold nothing
    if (!held || performance.now() - held.at > HOLD_MS) return;
    const restore = () => {
      if (Math.abs(window.scrollY - held.y) > 0.5) {
        window.scrollTo({ top: held.y, left: window.scrollX, behavior: "instant" });
      }
    };
    restore();
    let frames = 0;
    let raf = 0;
    const again = () => {
      restore();
      if (++frames < 2) raf = window.requestAnimationFrame(again);
    };
    raf = window.requestAnimationFrame(again);
    return () => window.cancelAnimationFrame(raf);
  }, [on]);

  /** Notes where the page stands as a press or key reaches the switch, before focus can move it. */
  const note = () => {
    hold.current = { y: window.scrollY, at: performance.now() };
  };

  const pick = (key: string) => {
    picked.current = true;
    // a press or key just noted a position (the hold is only for this press, not a stale one)
    if (!hold.current || performance.now() - hold.current.at > HOLD_MS) {
      hold.current = { y: window.scrollY, at: performance.now() };
    }
    setOn(key);
  };

  return (
    <div
      ref={box}
      className="csl-switch"
      data-motion="live"
      data-ready={ready ? "" : undefined}
      onKeyDownCapture={note}
      onPointerDownCapture={note}
    >
      <div ref={track} className="csl-scrub">
        <div className="csl-scrub-pin" data-scrub-pin="">
          <SliderLocale>
            <Tabs className="contents" selectedKey={on} onSelectionChange={(k) => pick(String(k))}>
              {/* At phone width seven labels do not fit: the same sports are one picker (L21) */}
              <PhoneSwitch
                closeLabel={closeLabel}
                label={label}
                options={sports}
                value={on}
                onChange={pick}
                onOpen={() => {
                  picked.current = true;
                }}
              />
              <Tabs.ListContainer className={`max-w-full self-center ${PHONE_HIDE}`}>
                <Tabs.List aria-label={label}>
                  {sports.map((s) => (
                    <Tabs.Tab key={s.key} id={s.key} onPress={() => pick(s.key)}>
                      {s.label}
                      {ready ? <Tabs.Indicator /> : null}
                    </Tabs.Tab>
                  ))}
                </Tabs.List>
              </Tabs.ListContainer>
              <div className="csl-panes">
                {panes.map((p) => (
                  <Tabs.Panel
                    key={p.key}
                    shouldForceMount
                    className="csl-pane m-0 p-0"
                    hidden={p.key !== on}
                    id={p.key}
                  >
                    {p.node}
                  </Tabs.Panel>
                ))}
              </div>
            </Tabs>
          </SliderLocale>
        </div>
      </div>
      {rest?.map((p) => (
        <div key={p.key} className="csl-rest" hidden={p.key !== on}>
          {p.node}
        </div>
      ))}
    </div>
  );
}
