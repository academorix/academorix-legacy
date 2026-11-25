"use client";

/**
 * The hero's sport switch (board LandCoachStudioLayersP1: Football, Basketball, Volleyball …): the
 * library Tabs (arrow keys, Home and End come from it); a press shows that sport's stack, already
 * drawn on the server (`panes`), and hides the others. Every pane keeps the same box, so nothing
 * moves around it.
 *
 * Scroll (owner, 16 Nov): chips and stage sit in one pinned box (`.csl-scrub-pin`, the Tabs root)
 * inside a tall track (`.csl-scrub`); the page's scroll writes `--sp` on the track (`useScrollScrub`) and the stacks open
 * from one combined board into their seven layers as it grows (`styles/land/coach-studio.css`). The
 * track, the pin and `--sp` outlive a sport change, so picking a sport swaps the surface and the
 * scroll position stays where it is. `rest` is what follows the pinned part (the phone's legend).
 *
 * Motion (PAGE-TYPES 8): the switch is a live moment. While the page's motion script marks it
 * `data-live` (it is the part most in view and the tab is visible) it steps to the next sport every
 * 4 s, so the stage plays through the surfaces one after another (each opens its stack as it
 * appears); the first press, key or touch from the visitor stops it for good (hover or focus pauses it). Under reduced motion
 * the script never marks it, so the picked sport simply stays.
 */
import { Tabs } from "@heroui/react";
import { useEffect, useRef, useState, type ReactNode } from "react";

import { useScrollScrub } from "../../kit/scroll-scrub";
import { SliderLocale } from "../../util/slider-locale";

export function SportSwitch({
  sports,
  label,
  initial,
  panes,
  rest,
}: {
  sports: readonly { key: string; label: string }[];
  /** Accessible name of the group. */
  label: string;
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
  const keys = sports.map((s) => s.key).join("|");

  useScrollScrub(track);

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => setReady(true));
    return () => window.cancelAnimationFrame(frame);
  }, []);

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

  return (
    <div ref={box} className="csl-switch" data-motion="live" data-ready={ready ? "" : undefined}>
      <div ref={track} className="csl-scrub">
        <div className="csl-scrub-pin" data-scrub-pin="">
          <SliderLocale>
            <Tabs className="contents" selectedKey={on} onSelectionChange={(k) => pick(String(k))}>
              <Tabs.ListContainer className="max-w-full self-center">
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
