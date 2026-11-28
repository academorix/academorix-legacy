/*
 * Opening a stored file through a signed link, as pure functions (no React, no package runtime, so the
 * node test runs this file as it is). `components/signed-link.tsx` is the one place that opens a file
 * (a document an official opened, a logo's preview, an export):
 *
 *   - the link is asked for on the press (`createDownload`), never kept: it is not put in a cache, in the
 *     address, in storage or in a log, and it is dropped when it has ended or the screen closes;
 *   - a real link opens in a new tab with `noopener` and no referrer; the demo's own object store has no
 *     address a browser can open, so its bytes are fetched into a blob and the blob opens;
 *   - a link ends after the seconds the server said; the person is told and a press asks for a new one;
 *   - a refusal says why in plain words (the file is still being checked, it is gone, the link ran out).
 */

/** The features of the new tab: never a reference back to this page, never its address as referrer. */
export const NEW_TAB_FEATURES = "noopener,noreferrer";

/**
 * Whether the bytes must be fetched into a blob to open: the demo's object store answers a scheme of
 * its own (not http or https), which no browser opens. Decided by the link's shape, so no literal of
 * the demo's scheme is in the app.
 */
export const opensAsBlob = (url: string): boolean => !/^https?:/i.test(url);

/** Whole seconds a link still works, never negative. */
export function secondsLeft(expiresAt: string, now: number): number {
  const at = Date.parse(expiresAt);
  return Number.isNaN(at) ? 0 : Math.max(0, Math.ceil((at - now) / 1000));
}

/** Whether the link has ended by the clock. */
export const hasEnded = (expiresAt: string, now: number): boolean =>
  secondsLeft(expiresAt, now) === 0;

/** When to drop a link from the page's memory: the moment it ends, or at once when it already has. */
export const dropAfterMs = (expiresAt: string, now: number): number =>
  secondsLeft(expiresAt, now) * 1000;

export type LinkFailure =
  | "expired"
  | "not_clean"
  | "gone"
  | "not_allowed"
  | "offline"
  | "unavailable"
  | "unknown";

interface ErrorLike {
  code?: unknown;
  reason?: unknown;
  kind?: unknown;
}

/** What went wrong in asking for or fetching a link, read by the error's shape. `null` for a cancel. */
export function linkFailureOf(error: unknown): LinkFailure | null {
  if (typeof error !== "object" || error === null) return "unknown";
  const e = error as ErrorLike;
  if (e.kind === "cancelled") return null;
  if (e.reason === "expired") return "expired";
  if (e.reason === "not_clean" || e.reason === "scan_pending") return "not_clean";
  switch (e.code) {
    case "not_found":
      return "gone";
    case "permission_denied":
      return "not_allowed";
    case "unavailable":
      return e.kind === "network" ? "offline" : "unavailable";
    default:
      return "unknown";
  }
}

/** The failures a press of the same button can mend by asking for a new link. */
export const retryableFailure = (failure: LinkFailure): boolean =>
  failure === "expired" ||
  failure === "offline" ||
  failure === "unavailable" ||
  failure === "unknown";

/** The state of one file-opening button. */
export type LinkState =
  | { phase: "idle" }
  | { phase: "opening" }
  | { phase: "opened"; expiresAt: string }
  | { phase: "ended" }
  | { phase: "failed"; failure: LinkFailure };

/** A link that was opened and has since ended is shown as ended: the next press asks for a new one. */
export function settle(state: LinkState, now: number): LinkState {
  return state.phase === "opened" && hasEnded(state.expiresAt, now) ? { phase: "ended" } : state;
}
