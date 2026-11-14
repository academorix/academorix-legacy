/*
 * The error model, the same as `@academorix/api` (which mirrors Encore's APIError codes), so a
 * screen handles a fixture error and a live error the same way. When the contract moves into
 * `@academorix/api` this file is replaced by that package's own export.
 */
export type ApiErrorCode =
  | "unauthenticated"
  | "permission_denied"
  | "not_found"
  | "invalid_argument"
  | "failed_precondition"
  | "aborted"
  | "resource_exhausted"
  | "unavailable";

/** A field-level problem, e.g. `{ field: "reason", message: "Write at least 20 characters" }`. */
export interface ApiFieldError {
  field: string;
  message: string;
}

export class ApiError extends Error {
  constructor(
    readonly code: ApiErrorCode,
    message: string,
    /** Present on `invalid_argument`, so forms can mark each field. */
    readonly details: readonly ApiFieldError[] = [],
    /**
     * A stable reason a screen may translate (`suppressed_group`, `same_approver`, …). The
     * message stays the fallback.
     */
    readonly reason?: string,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

export function isApiError(e: unknown, code?: ApiErrorCode): e is ApiError {
  return e instanceof ApiError && (code === undefined || e.code === code);
}

/** A method whose domain is switched to `http` before its endpoint exists. Retrying is pointless. */
export class NotAvailableError extends ApiError {
  constructor(what: string) {
    super("unavailable", `${what} has no endpoint on this server yet.`);
    this.name = "NotAvailableError";
  }
}

export const isNotAvailable = (e: unknown): e is NotAvailableError =>
  e instanceof NotAvailableError;

/** Whether a failed read is worth retrying: a network hiccup is, an answer is not. */
export function isRetryableError(e: unknown): boolean {
  if (isNotAvailable(e)) return false;
  if (!(e instanceof ApiError)) return true;
  return e.code === "unavailable" || e.code === "aborted";
}
