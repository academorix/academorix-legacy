/*
 * What a failed call is, for every screen, in one place and with no imports (the node test runs
 * this file as it is, so an error is read by its shape: `code`, `reason`, `kind`, `retryAfterSeconds`,
 * `requestId`, which is what `@academorix/oversight-api`'s `ApiError` carries).
 *
 * Two readers sit on top of it:
 *   - a read that failed (`ErrorState`, `QueryState`, a widget) asks `errorViewOf`: the category the
 *     state is drawn as, the one next step it offers and the server's reference (request id);
 *   - a write that failed asks `lib/write-failure.ts` (the fields to mark, a step-up to open, a stale
 *     revision) and `lib/failure-message.ts` (the words), which read the same shapes.
 *
 * The rules, so no screen invents its own:
 *   - a cancelled call is no failure at all (a screen left, a sheet closed): nothing is drawn;
 *   - `principal_not_allowed` / `authority_principal_required` are a plain "Not available" (a not-found
 *     that says nothing of why, so nothing about what exists leaks);
 *   - `reauth_required` (the platform's `step_up_required`) and `second_factor_required` (the
 *     platform's `realm_second_factor_required`) open the step-up sheet, and the person presses again;
 *   - `resource_exhausted` is its own state with the server's wait counted down, never a plain retry;
 *   - `aborted` (a stale revision) is "This has changed", resolved by loading the current version;
 *   - the network being gone and the server being unable to answer are different words: the first
 *     says the device has no connection, the second that the service is resting.
 */

export type ErrorCategory =
  | "validation"
  | "permission"
  | "network"
  | "conflict"
  | "server"
  | "not_found"
  | "expired"
  | "unavailable"
  /** `resource_exhausted`: too many calls; the server may have said how long to wait. */
  | "rate_limited"
  /** `principal_not_allowed` / `authority_principal_required`: a plain not-found that says nothing of why. */
  | "not_available"
  /** The authority asks for a second factor, or a recent proof, and this session has none yet. */
  | "second_factor";

/** What the state offers: the same read again, the page again, the step-up, a wait, or nothing. */
export type ErrorAction = "retry" | "reload" | "step_up" | "wait" | "none";

export interface ErrorView {
  category: ErrorCategory;
  action: ErrorAction;
  /** The server's reference for the call, for support to find it (never shown for a network failure). */
  requestId?: string;
  /** The wait the server named, in seconds (`Retry-After`). */
  retryAfterSeconds?: number;
}

interface ErrorLike {
  name?: unknown;
  code?: unknown;
  reason?: unknown;
  kind?: unknown;
  requestId?: unknown;
  retryAfterSeconds?: unknown;
}

const asError = (e: unknown): ErrorLike | null =>
  typeof e === "object" && e !== null ? (e as ErrorLike) : null;

/** The caller cancelled (a screen left, a sheet closed, Stop was pressed): not a failure. */
export function isCancelledLike(error: unknown): boolean {
  const e = asError(error);
  return e !== null && (e.kind === "cancelled" || e.name === "CancelledError");
}

/**
 * The call never got an answer: the typed network error, or a bare `TypeError` (what `fetch` throws
 * when it cannot connect, before an adapter wraps it).
 */
export function isNetworkLike(error: unknown): boolean {
  const e = asError(error);
  if (!e) return false;
  if (e.kind === "cancelled") return false;
  if (e.code === "unavailable" && e.kind === "network") return true;
  return error instanceof TypeError && e.code === undefined;
}

/** A refusal this session can clear with a step-up (a recent proof, or the realm's second factor). */
export function isStepUpLike(error: unknown): boolean {
  const e = asError(error);
  return e !== null && (e.reason === "reauth_required" || e.reason === "second_factor_required");
}

/** `principal_not_allowed` / `authority_principal_required`. */
export function isNotAvailableLike(error: unknown): boolean {
  const e = asError(error);
  return (
    e !== null &&
    e.code === "not_found" &&
    (e.reason === "principal_not_allowed" || e.reason === "authority_principal_required")
  );
}

export function errorCategoryOf(error: unknown): ErrorCategory {
  if (isNetworkLike(error)) return "network";
  const e = asError(error);
  // Anything that is not the contract's own error is the server failing, whatever it threw.
  if (!e || typeof e.code !== "string") return "server";
  if (isNotAvailableLike(error)) return "not_available";
  if (isStepUpLike(error)) return "second_factor";
  switch (e.code) {
    case "permission_denied":
      return "permission";
    case "not_found":
      return "not_found";
    case "unauthenticated":
      return "expired";
    case "invalid_argument":
      return "validation";
    case "failed_precondition":
    case "aborted":
      return "conflict";
    case "resource_exhausted":
      return "rate_limited";
    case "unavailable":
      return "unavailable";
    default:
      return "server";
  }
}

const ACTION: Record<ErrorCategory, ErrorAction> = {
  validation: "none",
  permission: "none",
  network: "retry",
  conflict: "reload",
  server: "retry",
  not_found: "none",
  expired: "reload",
  unavailable: "retry",
  rate_limited: "wait",
  not_available: "none",
  second_factor: "step_up",
};

/** The server's id of the failed call, when the error carries one. */
export function requestIdOfError(error: unknown): string | undefined {
  const id = asError(error)?.requestId;
  return typeof id === "string" && id.length > 0 ? id : undefined;
}

/** The wait the server named for this refusal, in whole seconds. */
export function waitOfError(error: unknown): number | undefined {
  const e = asError(error);
  if (!e || (e.code !== "resource_exhausted" && e.code !== "unavailable")) return undefined;
  const s = e.retryAfterSeconds;
  return typeof s === "number" && Number.isFinite(s) && s > 0 ? Math.ceil(s) : undefined;
}

/** The whole reading of a failed read, or `null` for a cancelled call (nothing to draw). */
export function errorViewOf(error: unknown): ErrorView | null {
  if (isCancelledLike(error)) return null;
  const category = errorCategoryOf(error);
  const requestId = category === "network" ? undefined : requestIdOfError(error);
  const retryAfterSeconds = waitOfError(error);
  // A refusal that named a wait is counted down before the retry is offered; a rate limit that named
  // none is a plain "try again in a moment".
  const waits =
    (category === "rate_limited" || category === "unavailable") && retryAfterSeconds !== undefined;
  return {
    category,
    action: waits ? "wait" : category === "rate_limited" ? "retry" : ACTION[category],
    ...(requestId ? { requestId } : {}),
    ...(retryAfterSeconds !== undefined ? { retryAfterSeconds } : {}),
  };
}
