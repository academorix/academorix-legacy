"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

/** How often the page re-reads the score while the match is on (the API caches ten seconds). */
export const LIVE_REFRESH_MS = 20_000;

/**
 * Keeps the public live scoreboard current (L-C1): a data refresh, not motion, so it runs under
 * reduced motion too (the land kit's `useLoop` is for demos and stops there). It re-reads the page
 * while the tab is visible and the match is on, and stops at full time. Nothing moves: the numbers
 * change in place and the "Updated" line is announced politely.
 */
export function LiveRefresh({ active }: { active: boolean }) {
  const router = useRouter();
  useEffect(() => {
    if (!active) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const tick = () => {
      if (document.visibilityState === "visible") router.refresh();
      timer = setTimeout(tick, LIVE_REFRESH_MS);
    };
    timer = setTimeout(tick, LIVE_REFRESH_MS);
    return () => {
      if (timer !== undefined) clearTimeout(timer);
    };
  }, [active, router]);
  return null;
}
