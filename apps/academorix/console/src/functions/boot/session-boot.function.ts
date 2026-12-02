/*
 * The console's wait for its session (ACA-3022): what the gates show while the start-up check and
 * the `me` read are out. Before this the loading screen stayed up for as long as they took, so an API
 * answering 503, or not answering at all, kept the page body spinning behind the edge's "Can't reach
 * Academorix" banner. Now a read that fails without an answer (a 5xx, no connection), or a wait longer
 * than SESSION_BOOT_LIMIT_MS, shows the console's outage state with Retry; a 401 still goes to sign-in.
 *
 * Pure and React-free so the rules are tested under `node --test` (src/functions/__tests__/session-boot.test.ts);
 * the hook and the screen are `components/console-session/session-outage.tsx`.
 */

/** How long the gates wait for the session before they show the outage state (CTO brief: about 10 s). */
export const SESSION_BOOT_LIMIT_MS = 10_000;

/** Why the outage state shows: the read failed without an answer, or nothing came back in time. */
export type SessionOutageReason = "failed" | "timeout";

/** What a gate shows: the loading screen, the outage state, or the console. */
export type SessionBootView =
  | { readonly kind: "wait" }
  | { readonly kind: "outage"; readonly reason: SessionOutageReason }
  | { readonly kind: "go" };

/** The facts a gate decides from, all read from the console session. */
export interface SessionBootInput {
  /** The gate's view of the session (`sessionStatus`). */
  readonly status: "loading" | "signed_out" | "ready";
  /** The `me` read failed without an answer and no member is held (`sessionUnreachable`). */
  readonly unreachable: boolean;
  /** `me` is being read again (a Retry, or react-query's own refetch). */
  readonly fetching: boolean;
  /** This attempt has waited longer than SESSION_BOOT_LIMIT_MS. */
  readonly timedOut: boolean;
}

const WAIT: SessionBootView = { kind: "wait" };
const GO: SessionBootView = { kind: "go" };

/**
 * Whether the gate is waiting on the session: the first check and read, or a Retry of a read that
 * failed. Only a wait runs the time limit; a signed-out session never does (its redirect is on its way).
 */
export function sessionBootWaiting(i: Omit<SessionBootInput, "timedOut">): boolean {
  if (i.status === "signed_out") return false;
  return i.status === "loading" || (i.unreachable && i.fetching);
}

/**
 * What the gate shows. A signed-out session (a 401) keeps today's way: the loading screen while the
 * gate's redirect takes the person to sign-in, never the outage state. A wait past the limit is the
 * outage state ("timeout"); a read that failed without an answer is the outage state ("failed"); a
 * Retry of it is the loading screen again until it answers or runs out of time.
 */
export function sessionBootView(i: SessionBootInput): SessionBootView {
  if (i.status === "signed_out") return WAIT;
  if (sessionBootWaiting(i)) return i.timedOut ? { kind: "outage", reason: "timeout" } : WAIT;
  if (i.unreachable) return { kind: "outage", reason: "failed" };
  return GO;
}

/**
 * What Retry asks again: the start-up session check while it has not answered (`signedIn` still
 * unknown), otherwise the `me` read.
 */
export function sessionRetryStep(signedIn: boolean | undefined): "check" | "me" {
  return signedIn === undefined ? "check" : "me";
}

/**
 * Starts the time limit of one wait: `onLimit` runs once after `limitMs`. Returns the cancel (the wait
 * ended, or a Retry started a new one).
 */
export function startSessionBootLimit(
  onLimit: () => void,
  limitMs: number = SESSION_BOOT_LIMIT_MS,
): () => void {
  const id = setTimeout(onLimit, limitMs);
  return () => clearTimeout(id);
}
