import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";

import type { ChangeFeed, LiveConnection, LiveStatus, LiveSurface } from "../contracts/live";
import { useOversightApi } from "./context";
import { oversightReadOptions, refreshOversight, useOversightRead } from "./hooks";

/*
 * Live data (section 4, SESSION; `getLiveStatus`, `listChanges`). The reads live under their own
 * query root, `live`, so that refreshing what a change makes stale never refreshes the feed itself.
 * The decisions are pure and tested (`changeFeedStep`, `changeFeedDelayMs`, `surfaceIsStale`); the hooks
 * only run them.
 */

/** Polls the surfaces' freshness, by the server's hint (30 s). Pass `enabled: false` to pause (a hidden tab). */
export const useLiveStatus = (options: { enabled?: boolean } = {}) =>
  useOversightRead("live", "getLiveStatus", undefined, {
    enabled: options.enabled,
    refetchInterval: 30_000,
    staleTime: 10_000,
  });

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
  const [cursor, setCursor] = useState<string | undefined>(undefined);
  const [delay, setDelay] = useState(5000);
  // Failed asks in a row: the wait doubles (`changeFeedBackoffMs`) until one is answered.
  const [failures, setFailures] = useState(0);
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
  useEffect(() => {
    if (failedAt > 0) setFailures((f) => f + 1);
  }, [failedAt]);
  useEffect(() => {
    if (!data) return;
    setFailures(0);
    const step = changeFeedStep(data);
    setDelay(changeFeedDelayMs(data));
    if (step.cursor !== cursor) setCursor(step.cursor);
    if (step.reset) void refreshOversight(qc, "all");
    else if (step.refresh.length) void refreshOversight(qc, step.refresh);
    // The feed answered: what it said is applied once, for this answer.
  }, [data]);
  return {
    cursor,
    changes: data?.changes ?? [],
    isLoading: feed.isLoading,
    error: feed.error,
    /** Failed asks in a row (the wait before the next one grows with it). */
    failures,
  };
}
