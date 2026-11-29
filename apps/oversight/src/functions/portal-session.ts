/*
 * The academy portal's session, as pure functions (no React, no package runtime: types only, so the node test
 * runs this file as it is). The portal has no sign-in of its own: a person signs in to their academy's own
 * Academorix account and the portal receives a hand-off naming the academy and the role (`PortalSession`).
 * The academy and the role are the session's: no page, no address and no request names them.
 *
 *   phase    what a portal page shows: its page, the sign-in, a wait, a failure. A build on sample data (the
 *            fixture adapter) has no gate: its portal opens as the sample academy's owner, as before
 *   why      the sign-in page's reason, from the address the hand-off came back to (`?why=`) or from this
 *            page having had a session a moment ago
 *   expiry   how long the session has: the nearer of the idle end and the absolute end, counted on the
 *            device's clock from the server's `serverNow`
 */

export type PortalPhase = "open" | "sign_in" | "loading" | "offline" | "error";

export function portalPhaseOf(input: {
  /** A page of a build on sample data is open without a session. */
  gated: boolean;
  isPending: boolean;
  isError: boolean;
  /** The read waits for the network. */
  paused: boolean;
  /** `null` is "no one is signed in to the portal". */
  signedIn: boolean | undefined;
}): PortalPhase {
  if (!input.gated) return "open";
  if (input.signedIn === true) return "open";
  if (input.isError) return "error";
  if (input.isPending || input.signedIn === undefined) return input.paused ? "offline" : "loading";
  return "sign_in";
}

export type PortalWhy = "ended" | "not_member" | "failed";

const WHY: readonly string[] = ["ended", "not_member", "failed"];

/** The reason the sign-in page opens with, and the reference of a hand-off that failed. */
export function portalWhyOf(
  params: Pick<URLSearchParams, "get">,
  hadSession: boolean,
): { why: PortalWhy | null; reference: string | null } {
  const asked = params.get("why");
  const why = WHY.includes(asked ?? "") ? (asked as PortalWhy) : hadSession ? "ended" : null;
  const ref = params.get("ref");
  // A reference is a short word of letters, digits and dashes: never markup, never a long text.
  return { why, reference: ref && /^[A-Za-z0-9-]{4,40}$/.test(ref) ? ref : null };
}

export interface PortalTimes {
  expiresAt: string;
  idleExpiresAt: string;
  serverNow: string;
}

export type PortalExpiry =
  | { state: "ok"; remainingMs: number }
  | { state: "expiring"; remainingMs: number }
  | { state: "ended"; remainingMs: 0 };

/**
 * Where the session stands now: the server's clock at the time of the read, moved on by the device's clock
 * since (`readAt` is the device time of the read), so a wrong device clock cannot end or extend a session.
 */
export function portalExpiryOf(
  session: PortalTimes,
  nowMs: number,
  readAt: number,
  warnSeconds = 120,
): PortalExpiry {
  const server = Date.parse(session.serverNow);
  const elapsed = Math.max(0, nowMs - readAt);
  const end = Math.min(Date.parse(session.expiresAt), Date.parse(session.idleExpiresAt));
  if (Number.isNaN(server) || Number.isNaN(end)) return { state: "ok", remainingMs: Infinity };
  const remainingMs = end - (server + elapsed);
  if (remainingMs <= 0) return { state: "ended", remainingMs: 0 };
  return remainingMs <= warnSeconds * 1000
    ? { state: "expiring", remainingMs }
    : { state: "ok", remainingMs };
}

/** "1:45" for a countdown. */
export function clockOfMs(ms: number): string {
  const seconds = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}
