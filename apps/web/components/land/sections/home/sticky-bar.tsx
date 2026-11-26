"use client";

import { useMemo, useSyncExternalStore } from "react";

import { Cta } from "../../kit/cta";
import { browserEnv, createStickyWatch } from "../sticky-watch";

/**
 * The phone's sticky action bar (`.ld-sticky`, shown below 768px only): "Book a demo", always in
 * reach once the hero's own actions have scrolled away, so a view never shows two lime actions.
 */
export function StickyBar({
  watchId,
  label,
  href,
  text,
}: {
  /** id of the hero's actions; the bar shows once they are above the viewport. */
  watchId: string;
  /** Accessible name of the bar. */
  label: string;
  href: string;
  text: string;
}) {
  const watch = useMemo(() => createStickyWatch(browserEnv, watchId, null, true), [watchId]);
  const show = useSyncExternalStore(watch.subscribe, watch.getSnapshot, () => false);
  return (
    <aside aria-label={label} className="ld-sticky home-sticky" data-show={show ? "" : undefined}>
      <Cta block href={href} size="lg" track="cta.home.sticky.demo">
        {text}
      </Cta>
    </aside>
  );
}
