import type { LiveConnection, LiveStatus, LiveSurface } from "@academorix/oversight-api";

/*
 * What the live feed says to a screen, with no React (the node test runs this file as it is). The shell mounts
 * the change feed and the surfaces' status once (`components/live-feed.tsx`); this file decides what they mean:
 *
 *   indicator   the top bar's word: live (the figures follow the server), delayed (older than the server said
 *               they may be) or offline (the device has no network, or the server is not answering)
 *   freshness   one surface's "as of": when its figures are from, and whether they are old
 *
 * A call the official may not make (their role has no live surfaces) is not "offline": it draws nothing.
 */

export type LiveIndicator = "live" | "delayed" | "offline";

/** How the last read of the status failed, when it did. `network`: no answer; `other`: the server answered no. */
export type LiveFailure = "network" | "other" | null;

export interface Freshness {
  surface: LiveSurface;
  /** When the surface's figures are from. */
  asOf: string;
  /** The server says it is `delayed` or `offline`, or `asOf` is past `staleAfterSeconds`. */
  stale: boolean;
  connection: LiveConnection;
}

const isOld = (asOf: string, staleAfterSeconds: number, nowMs: number): boolean =>
  nowMs - Date.parse(asOf) > staleAfterSeconds * 1000;

export function freshnessOf(
  status: LiveStatus | undefined,
  surface: LiveSurface,
  nowMs: number,
): Freshness | null {
  const s = status?.surfaces.find((x) => x.surface === surface);
  if (!s) return null;
  return {
    surface,
    asOf: s.asOf,
    connection: s.connection,
    stale: s.connection !== "live" || isOld(s.asOf, s.staleAfterSeconds, nowMs),
  };
}

/**
 * The top bar's word, or `null` when there is nothing to say (the status was not asked for, or the server
 * refused it for this role). No network is offline whatever the last answer was; a failed read with no answer
 * to show is offline too.
 */
export function liveIndicator(input: {
  status: LiveStatus | undefined;
  failure: LiveFailure;
  online: boolean;
  nowMs: number;
}): LiveIndicator | null {
  const { status, failure, online, nowMs } = input;
  if (!online) return "offline";
  if (!status) return failure === "network" ? "offline" : null;
  if (status.surfaces.some((s) => s.connection === "offline")) return "offline";
  // The last read failed on the network: what is shown is the last answer, and it is getting old.
  if (failure === "network") return "delayed";
  if (
    status.surfaces.some(
      (s) => s.connection === "delayed" || isOld(s.asOf, s.staleAfterSeconds, nowMs),
    )
  )
    return "delayed";
  return "live";
}

/** Whether the feed and the status are asked for: not while the tab is hidden. */
export const feedEnabled = (visibility: "visible" | "hidden" | "prerender" | undefined): boolean =>
  visibility !== "hidden";
