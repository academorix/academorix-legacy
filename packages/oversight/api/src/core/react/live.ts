import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";

import type { ChangeFeed, LiveConnection, LiveStatus, LiveSurface } from "../../contracts/live";
import { useOversightApi } from "./context";
import { oversightReadOptions, refreshOversight, useOversightRead } from "./hooks";

/*
 * Live data (section 4, SESSION; `getLiveStatus`, `listChanges`). The reads live under their own
 * query root, `live`, so that refreshing what a change makes stale never refreshes the feed itself.
 * The decisions are pure and tested (`changeFeedStep`, `changeFeedDelayMs`, `surfaceIsStale`); the hooks
 * only run them.
 */

/**
 * How long to wait before reading the surfaces' status again: the server's hint (`retryAfterSeconds`), never
 * under five seconds (it is a freshness read, not the feed) and never over five minutes. 30 seconds until the
 * first answer. Pure.
 */
export function liveStatusPaceMs(retryAfterSeconds: number | undefined): number {
  if (retryAfterSeconds === undefined || !Number.isFinite(retryAfterSeconds)) return 30_000;
  return Math.min(300_000, Math.max(5_000, Math.round(retryAfterSeconds * 1000)));
}

/**
 * Polls the surfaces' freshness at the pace the last answer asked for (`retryAfterSeconds`, held by
 * `liveStatusPaceMs`; 30 seconds until the first answer). Pass `enabled: false` to pause (a hidden tab).
 */
export const useLiveStatus = (options: { enabled?: boolean } = {}) => {
  const [pace, setPace] = useState(30_000);
  const status = useOversightRead("live", "getLiveStatus", undefined, {
    enabled: options.enabled,
    refetchInterval: pace,
    staleTime: Math.min(10_000, pace),
  });
  // The pace follows the server's hint (set while rendering, once per change of the answer).
  const hint = status.data ? liveStatusPaceMs(status.data.retryAfterSeconds) : undefined;
  if (hint !== undefined && hint !== pace) setPace(hint);
  return status;
};

/** What one answer of the feed asks of a screen. Pure. */
export interface ChangeFeedStep {
  /** The cursor to send next. */
  cursor: string;
  /** The domain roots to read again, once each (empty when nothing changed). */
  refresh: readonly string[];
  /** Ask everything again (the cursor was too old). */
  reset: boolean;
  /** Ask again at once (more changes wait). */
  more: boolean;
}

export function changeFeedStep(feed: ChangeFeed): ChangeFeedStep {
  const roots = new Set<string>();
  for (const c of feed.changes) for (const r of c.refresh) roots.add(r);
  return { cursor: feed.cursor, refresh: [...roots], reset: feed.reset, more: feed.hasMore };
}

/** How long to wait before asking the feed again: the server's hint, never under a second, never over a minute. */
export function changeFeedDelayMs(
  feed: Pick<ChangeFeed, "retryAfterSeconds" | "hasMore"> | undefined,
): number {
  if (!feed) return 5000;
  if (feed.hasMore) return 250;
  return Math.min(60_000, Math.max(1000, feed.retryAfterSeconds * 1000));
}

/**
 * How long to wait after the feed could not be asked: the normal wait, doubled for each failure in a row,
 * never over a minute. One answer puts it back (`failures` is 0). Pure.
 */
export function changeFeedBackoffMs(baseMs: number, failures: number): number {
  if (failures <= 0) return baseMs;
  return Math.min(60_000, baseMs * 2 ** Math.min(failures, 6));
}

/** What the feed hook keeps between two asks. */
export interface ChangeFeedState {
  /** The cursor to send next (none before the first answer). */
  cursor: string | undefined;
  /** The wait before the next ask, from the last answer (5 seconds until the first). */
  delay: number;
  /** Failed asks in a row (the wait before the next one grows with it). */
  failures: number;
}

export const INITIAL_CHANGE_FEED: ChangeFeedState = { cursor: undefined, delay: 5000, failures: 0 };

/** The state after the feed could not be asked, or after it answered. Pure. */
export function changeFeedNext(
  state: ChangeFeedState,
  event: { failed: true } | { failed?: false; feed: ChangeFeed },
): ChangeFeedState {
  if (event.failed) return { ...state, failures: state.failures + 1 };
  return {
    cursor: changeFeedStep(event.feed).cursor,
    delay: changeFeedDelayMs(event.feed),
    failures: 0,
  };
}

/** Whether a surface's figures are old: the server says `delayed` or `offline`, or its `asOf` is past `staleAfterSeconds`. */
export function surfaceIsStale(
  status: LiveStatus | undefined,
  surface: LiveSurface,
  nowMs: number,
): boolean {
  const s = status?.surfaces.find((x) => x.surface === surface);
  if (!s) return false;
  if (s.connection !== "live") return true;
  return nowMs - Date.parse(s.asOf) > s.staleAfterSeconds * 1000;
}

/** The worst connection of the surfaces a screen shows (`offline` over `delayed` over `live`). */
export function worstConnection(
  status: LiveStatus | undefined,
  surfaces: readonly LiveSurface[],
): LiveConnection {
  const rows = status?.surfaces.filter((s) => surfaces.includes(s.surface)) ?? [];
  if (rows.some((r) => r.connection === "offline")) return "offline";
  if (rows.some((r) => r.connection === "delayed")) return "delayed";
  return "live";
}

/**
 * Follows the change feed: asks `listChanges` by the server's own pace, keeps the cursor, and asks
 * again the reads a change made stale (the rail counts through `session`, a list through its own
 * root). Nothing is wired to it yet: a screen (or the shell) mounts it once. `enabled: false`
 * pauses it (a hidden tab).
 */
export function useChanges(options: { enabled?: boolean } = {}) {
  const api = useOversightApi();
  const qc = useQueryClient();
  // The cursor, the wait and the failed asks in a row (the wait doubles, `changeFeedBackoffMs`, until one is answered).
  const [held, setHeld] = useState(INITIAL_CHANGE_FEED);
  const { cursor, delay, failures } = held;
  const feed = useQuery<ChangeFeed>(
    oversightReadOptions(
      api,
      "live",
      "listChanges",
      cursor === undefined ? {} : { sinceCursor: cursor },
      {
        enabled: options.enabled,
        refetchInterval: changeFeedBackoffMs(delay, failures),
        staleTime: 0,
        gcTime: 0,
      },
    ),
  );
  const data = feed.data;
  const failedAt = feed.errorUpdatedAt;
  // Each failed ask and each answer is applied once, while rendering, in the order they came (a failure, then an answer).
  const [seen, setSeen] = useState<{ failedAt: number; data: ChangeFeed | undefined }>({
    failedAt: 0,
    data: undefined,
  });
  if (seen.failedAt !== failedAt || seen.data !== data) {
    setSeen({ failedAt, data });
    let next = held;
    if (seen.failedAt !== failedAt && failedAt > 0) next = changeFeedNext(next, { failed: true });
    if (seen.data !== data && data) next = changeFeedNext(next, { feed: data });
    if (next !== held) setHeld(next);
  }
  // What an answer made stale is read again, once for each answer.
  useEffect(() => {
    if (!data) return;
    const step = changeFeedStep(data);
    if (step.reset) void refreshOversight(qc, "all");
    else if (step.refresh.length) void refreshOversight(qc, step.refresh);
  }, [data, qc]);
  return {
    cursor,
    changes: data?.changes ?? [],
    isLoading: feed.isLoading,
    error: feed.error,
    /** Failed asks in a row (the wait before the next one grows with it). */
    failures,
  };
}
