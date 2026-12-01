/*
 * How the app behaves with no network, and when what is on screen has gone old, with no React (the node
 * test runs this file as it is). One behaviour for every data view (apps/academorix/docs/src/internal/standards/ui.md 5g.7, "Offline"):
 *
 *   reads    pause while the browser is offline (react-query `networkMode: "online"`) and run again by
 *            themselves when it returns. A paused read with nothing to show says so ("Waiting for a
 *            connection"), never a skeleton that does not end; a paused read with rows keeps them and
 *            says how old they are.
 *   writes   are never queued: no write of Oversight is one that may wait for a connection (the standard
 *            queues only a desk's check-in; a decision, an approval, an export or a security change must
 *            be done by the person who is looking at it). A write sent with no network fails at once
 *            (`networkMode: "always"`), the screen says "No connection. Nothing was saved", and the
 *            person presses again, with the same idempotency key of the form, when they are back.
 *   strip    the app strip says it for the whole app while the browser is offline, or while the live
 *            status says the server is not answering. It stays while true.
 */

export const QUERY_NETWORK_MODE = "online" as const;
export const MUTATION_NETWORK_MODE = "always" as const;

/** What the whole-app strip says, or `null` when the network is fine. */
export type NetworkBanner = "offline" | "unreachable";

/**
 * `offline`: the browser itself has no network. `unreachable`: the device is online but the live status
 * says the server is not answering (the shell's one feed knows it). A role with no live surfaces has
 * no live word, which is not a lost connection.
 */
export function networkBannerOf(input: {
  online: boolean;
  live: "live" | "delayed" | "offline" | null;
}): NetworkBanner | null {
  if (!input.online) return "offline";
  return input.live === "offline" ? "unreachable" : null;
}

/** The reasons a data view says that what it shows may be old. */
export type StaleKind =
  /** The read is paused: there is no network and nothing newer can arrive. */
  | "paused"
  /** The last refresh failed: the rows are the last answer. */
  | "failed"
  /** The rows are older than the surface says they may be. */
  | "old";

/**
 * The stale line of a view that has rows: why they may be out of date, or `null` when they are fresh.
 * A view with no rows has no stale line (its state is a skeleton, an error or the offline state).
 */
export function staleKindOf(input: {
  hasData: boolean;
  /** `fetchStatus === "paused"`. */
  paused: boolean;
  /** A refresh failed while rows were on screen (`isRefetchError`). */
  refreshFailed: boolean;
  /** When the rows were last answered (ms since the epoch); `0` or less before the first answer. */
  updatedAt: number;
  /** How old they may be (the live surface's `staleAfterSeconds`); none means any age is fine. */
  staleAfterSeconds?: number;
  nowMs: number;
}): StaleKind | null {
  if (!input.hasData) return null;
  if (input.paused) return "paused";
  if (input.refreshFailed) return "failed";
  if (
    input.staleAfterSeconds !== undefined &&
    input.updatedAt > 0 &&
    input.nowMs - input.updatedAt > input.staleAfterSeconds * 1000
  )
    return "old";
  return null;
}

/** A view with nothing to show and a read that is paused is waiting for the network. */
export const isWaitingForNetwork = (input: { hasData: boolean; paused: boolean }): boolean =>
  !input.hasData && input.paused;

/**
 * What a read's screen draws, in the one order every screen uses: the rows when there are any (with a
 * stale line when they may be old), else the failure, else "waiting for a connection", else the skeleton.
 * A read that failed while rows are on screen keeps the rows.
 */
export type QueryPhase = "rows" | "error" | "offline" | "loading";

export function queryPhaseOf(input: {
  hasData: boolean;
  isError: boolean;
  paused: boolean;
}): QueryPhase {
  if (input.hasData) return "rows";
  if (input.isError) return "error";
  if (isWaitingForNetwork(input)) return "offline";
  return "loading";
}

/** The words of an age: whole minutes, never finer than a minute (a clock would only churn). */
export function ageMinutes(updatedAt: number, nowMs: number): number {
  return Math.max(0, Math.floor((nowMs - updatedAt) / 60_000));
}
