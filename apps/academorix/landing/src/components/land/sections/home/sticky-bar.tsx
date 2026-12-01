"use client";

import { useMemo, useSyncExternalStore } from "react";

import { Cta } from "#components/land/kit/cta";
import { FOOTER_LEGAL_ID, browserEnv, createStickyWatch } from "../sticky-watch";

/**
 * The phone's sticky action bar (`.ld-sticky`, shown below 768px only): "Book a demo", always in
 * reach once the hero's own actions have scrolled away, so a view never shows two lime actions, and
 * out of the way once the footer's legal line is in view, so it never covers the last line (ACA-2360).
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
  const watch = useMemo(() => createStickyWatch(browserEnv, watchId, FOOTER_LEGAL_ID), [watchId]);
  const show = useSyncExternalStore(watch.subscribe, watch.getSnapshot, () => false);
  return (
    <aside aria-label={label} className="ld-sticky home-sticky" data-show={show ? "" : undefined}>
      <Cta block href={href} size="lg" track="cta.home.sticky.demo">
        {text}
      </Cta>
    </aside>
  );
}
