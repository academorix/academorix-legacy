"use client";

import { useMemo, useSyncExternalStore } from "react";

import { Cta } from "#components/land/kit/cta";
import { FOOTER_LEGAL_ID, browserEnv, createStickyWatch } from "../sticky-watch";

/**
 * The phone's sticky action bar (`.ld-sticky`, below 768px only; LandOversightPhone boards):
 * "Request a briefing", in reach once the hero's own actions have scrolled away, and out of the way
 * while the briefing form is on screen, so a view never shows two lime actions, or the footer's legal
 * line, so it never covers the last line (ACA-2360). It is fixed, so showing it never moves the page.
 */
export function OvsStickyBar({
  watchIds,
  label,
  href,
  text,
}: {
  /** [the hero's actions, the target section]: the bar shows once the first is above the viewport and the second is not on screen. */
  watchIds: [string, string | null];
  /** Accessible name of the bar. */
  label: string;
  href: string;
  text: string;
}) {
  const [heroId, targetId] = watchIds;
  const watch = useMemo(
    () =>
      createStickyWatch(
        browserEnv,
        heroId,
        targetId ? [targetId, FOOTER_LEGAL_ID] : [FOOTER_LEGAL_ID],
      ),
    [heroId, targetId],
  );
  const show = useSyncExternalStore(watch.subscribe, watch.getSnapshot, () => false);
  return (
    <aside aria-label={label} className="ld-sticky ov-sticky" data-show={show ? "" : undefined}>
      <Cta block href={href} size="lg" track="oversight.sticky.briefing">
        {text}
      </Cta>
    </aside>
  );
}
