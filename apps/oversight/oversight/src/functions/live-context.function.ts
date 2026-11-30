import type { LiveSurface } from "@academorix/oversight-api";
import { createContext, useContext } from "react";

import type { Freshness, LiveIndicator } from "@/functions/live.function";

/*
 * What the shell's one live feed says, as a context (`components/live-feed.tsx` provides it). It lives
 * in its own file so the readers that sit inside the UI kit (the stale line, the offline strip) can
 * read it without importing the feed, which imports the kit.
 */

export interface LiveValue {
  indicator: LiveIndicator | null;
  freshness: (surface: LiveSurface) => Freshness | null;
}

export const LiveContext = createContext<LiveValue | null>(null);

/** A surface's "as of" and whether it is old, or `null` where the shell does not follow it. */
export function useLiveSurface(surface: LiveSurface | null): Freshness | null {
  const live = useContext(LiveContext);
  return live && surface ? live.freshness(surface) : null;
}

/**
 * The shell's live word (live, delayed, offline), or `null` where the shell does not follow the feed
 * (outside the shell, or a role with no live surfaces). The app strip reads it with the browser's network.
 */
export function useLiveIndicator(): LiveIndicator | null {
  return useContext(LiveContext)?.indicator ?? null;
}
