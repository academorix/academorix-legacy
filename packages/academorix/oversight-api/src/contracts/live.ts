import type { IsoDateTime } from "./common";

/*
 * LIVE DATA (section 4, SESSION): how fresh each surface is, and a small feed of what changed, so
 * a screen left open learns of a new alert, an approval waiting or a request that moved without
 * asking everything again. Polling now (`retryAfterSeconds`), a server-sent stream later behind the
 * same shapes: the feed's `cursor` is the position a stream would resume from.
 *
 * - A change says **what kind of thing changed and which reads it makes stale** (`refresh`, the
 *   domain roots of the product's reads), never a record: nothing a person could read is in it, so
 *   it can cross a proxy or a log. The screen asks the read again.
 * - A feed is cut to the caller's sections: an official who may not open alerts never hears
 *   `alert.created`.
 * - Both calls are reads (no idempotency key) and do not move the session's idle lifetime.
 */

export type LiveSurface =
  | "rail_counts"
  | "alerts"
  | "requests"
  | "approvals"
  | "cases"
  | "evidence"
  | "calls"
  | "wall";

/**
 * `live`: the figures follow the server's changes; `delayed`: they are the last the server worked
 * out, older than `staleAfterSeconds`; `offline`: the surface's source is not answering (the wall's
 * "Connection lost").
 */
export type LiveConnection = "live" | "delayed" | "offline";

export interface LiveSurfaceStatus {
  surface: LiveSurface;
  /** When the surface's figures are from. */
  asOf: IsoDateTime;
  /** After this many seconds without a change a screen says the figures may be old. */
  staleAfterSeconds: number;
  connection: LiveConnection;
}

export interface LiveStatus {
  /** The server's clock, for a screen to measure "as of" against. */
  serverNow: IsoDateTime;
  /** One row per surface the official may open. */
  surfaces: readonly LiveSurfaceStatus[];
  /** Seconds before asking again. */
  retryAfterSeconds: number;
}

export type ChangeKind =
  | "alert.created"
  | "approval.requested"
  | "request.updated"
  | "case.updated"
  | "count.changed";

/** The counters of the rail that `count.changed` names. */
export type LiveCounter = "alerts" | "evidence" | "cases" | "requests" | "approvals";

export interface Change {
  /** Opaque: the position of this change. */
  cursor: string;
  at: IsoDateTime;
  kind: ChangeKind;
  /** The domain roots of the reads this makes stale (`alerts`, `session`, ...). */
  refresh: readonly string[];
  /** For `count.changed`: which counter of the rail moved. */
  counter?: LiveCounter;
}

export interface ListChangesQuery {
  /**
   * The `cursor` of the last answer. Absent: the feed starts now (no changes, the current cursor).
   * A cursor the server no longer holds answers `reset: true` (ask everything again).
   */
  sinceCursor?: string;
  /** 1 to 100; the server's default is 50. */
  limit?: number;
}

export interface ChangeFeed {
  /** Send this back as `sinceCursor`. */
  cursor: string;
  /** Oldest first. */
  changes: readonly Change[];
  /** More changes wait past `limit`: ask again at once with the new cursor. */
  hasMore: boolean;
  /** The cursor was too old (or not ours): the screen asks all of its reads again. */
  reset: boolean;
  retryAfterSeconds: number;
}

export interface LiveApi {
  /** Per surface: when its figures are from, when they go stale, and whether they are live. */
  getLiveStatus(): Promise<LiveStatus>;
  /** What changed since a cursor, for polling now and a stream later. `invalid_argument` (`sinceCursor`) for a cursor that is not ours. */
  listChanges(query?: ListChangesQuery): Promise<ChangeFeed>;
}
