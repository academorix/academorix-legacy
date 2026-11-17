import { isApiError, isNetworkError, type LiveSurface } from "@academorix/oversight-api";
import { useChanges, useLiveStatus } from "@academorix/oversight-api/react";
import { CircleCheck, CircleExclamation, Clock, CloudSlash } from "@gravity-ui/icons";
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";

import { ToneChip } from "@/components/kit";
import { useFmt } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import {
  feedEnabled,
  freshnessOf,
  liveIndicator,
  type Freshness,
  type LiveFailure,
  type LiveIndicator,
} from "@/lib/live";

/*
 * The live feed, mounted once in the officials' shell (spec section 4, SESSION: `listChanges`, `getLiveStatus`).
 *
 *   - the change feed (`useChanges`) is followed at the server's pace (`retryAfterSeconds`, doubling while it
 *     cannot be asked): each change names the query roots it makes stale (the rail's counts, an alerts list, the
 *     approvals waiting) and those reads are asked again; nothing a person could read travels in it;
 *   - the surfaces' status (`useLiveStatus`) says when each surface's figures are from and when they go stale;
 *     the top bar shows one word from it (live, delayed, offline) and a figure's "as of" chip reads its surface;
 *   - both pause while the tab is hidden and ask again at once when it is shown, and the device having no network
 *     is "offline" without waiting for a call to fail.
 *
 * A screen never starts a second feed: it reads `useLiveSurface(surface)`.
 */

interface LiveValue {
  indicator: LiveIndicator | null;
  freshness: (surface: LiveSurface) => Freshness | null;
}

const LiveContext = createContext<LiveValue | null>(null);

/** Whether the tab is shown. The feed is paused while it is hidden. */
function usePageVisible(): boolean {
  const [visible, setVisible] = useState(() =>
    typeof document === "undefined" ? true : feedEnabled(document.visibilityState),
  );
  useEffect(() => {
    const on = () => setVisible(feedEnabled(document.visibilityState));
    document.addEventListener("visibilitychange", on);
    return () => document.removeEventListener("visibilitychange", on);
  }, []);
  return visible;
}

/** Whether the device has a network (the browser's word; a failed call says the rest). */
function useOnline(): boolean {
  const [online, setOnline] = useState(() =>
    typeof navigator === "undefined" ? true : navigator.onLine,
  );
  useEffect(() => {
    const up = () => setOnline(true);
    const down = () => setOnline(false);
    window.addEventListener("online", up);
    window.addEventListener("offline", down);
    return () => {
      window.removeEventListener("online", up);
      window.removeEventListener("offline", down);
    };
  }, []);
  return online;
}

/** A clock that ticks while the tab is shown, so a figure goes stale on screen without a new answer. */
function useNowMs(enabled: boolean, everyMs: number): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!enabled) return;
    // One tick at once when the tab is shown again, then every `everyMs`.
    const first = setTimeout(() => setNow(Date.now()), 0);
    const id = setInterval(() => setNow(Date.now()), everyMs);
    return () => {
      clearTimeout(first);
      clearInterval(id);
    };
  }, [enabled, everyMs]);
  return now;
}

const failureOf = (error: unknown): LiveFailure =>
  error === null || error === undefined ? null : isNetworkError(error) ? "network" : "other";

export function LiveProvider({ children }: { children: ReactNode }) {
  const visible = usePageVisible();
  const online = useOnline();
  const nowMs = useNowMs(visible, 15_000);
  // Once for the whole shell: the rail counts and every list follow what the feed says changed.
  useChanges({ enabled: visible });
  const status = useLiveStatus({ enabled: visible });
  const data = status.data;
  const error = status.error;
  const value = useMemo<LiveValue>(
    () => ({
      indicator: liveIndicator({
        status: data,
        // A refusal for this role (no live surfaces) is not a lost connection.
        failure: isApiError(error, "permission_denied") ? "other" : failureOf(error),
        online,
        nowMs,
      }),
      freshness: (surface) => freshnessOf(data, surface, nowMs),
    }),
    [data, error, online, nowMs],
  );
  return <LiveContext.Provider value={value}>{children}</LiveContext.Provider>;
}

/** A surface's "as of" and whether it is old, or `null` where the shell does not follow it. */
export function useLiveSurface(surface: LiveSurface): Freshness | null {
  const live = useContext(LiveContext);
  return live ? live.freshness(surface) : null;
}

const INDICATOR = {
  live: { tone: "default", icon: CircleCheck },
  delayed: { tone: "warning", icon: Clock },
  offline: { tone: "danger", icon: CloudSlash },
} as const;

/**
 * The top bar's quiet word: live, delayed or offline. Live is a small word that gives way on a phone; the
 * other two always show, with what they mean in the chip's name. A change of state is announced politely.
 */
export function LiveIndicatorChip() {
  const { t } = useI18n();
  const live = useContext(LiveContext);
  const state = live?.indicator ?? null;
  if (!state) return null;
  const { tone, icon } = INDICATOR[state];
  return (
    <span
      aria-live="polite"
      className={state === "live" ? "max-sm:hidden" : undefined}
      data-live-state={state}
      role="status"
    >
      <ToneChip icon={icon} label={t(`oversight.live.${state}`)} tone={tone} />
      <span className="sr-only">{t(`oversight.live.${state}.hint`)}</span>
    </span>
  );
}

/**
 * "As of" for a figure or a list: when its surface's figures are from, and, once they are older than the
 * server said they may be (or the server says delayed or offline), that they may be out of date.
 */
export function LiveAsOf({ surface }: { surface: LiveSurface }) {
  const { t } = useI18n();
  const { time } = useFmt();
  const fresh = useLiveSurface(surface);
  if (!fresh) return null;
  return fresh.stale ? (
    <ToneChip
      icon={CircleExclamation}
      label={t("oversight.live.asOf.stale", { time: time(fresh.asOf) })}
      tone="warning"
    />
  ) : (
    <span className="inline-flex items-center gap-1.5 text-xs whitespace-nowrap text-muted">
      <Clock aria-hidden className="size-3" />
      {t("oversight.live.asOf", { time: time(fresh.asOf) })}
    </span>
  );
}
