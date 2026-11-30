import {
  ApiError,
  isMaintenance,
  isNotAvailable,
  type ApiErrorCode,
  type ApiFieldError,
} from "../errors";
// The by-shape helpers only: the catalogue (`ERROR_CODES`, `errorCodeOf`) would put every code in a
// client's first load.
import { ERROR_CODE_FIELD, hasErrorCodeShape, stableCodeIn } from "@academorix/domain";
// From the split client's shared part: the barrel (`encore-client`) would pull in every service.
import { APIError as EncoreAPIError } from "../generated/encore/base";

/*
 * Encore → contract error mapping. Screens handle one error type (`ApiError`) whether the
 * fixture or the live API answered, so every Encore code folds onto the contract's closed set.
 */

/** Encore's error codes (`ErrCode` in the generated client) onto the contract's codes. */
const CODES: Readonly<Record<string, ApiErrorCode>> = {
  unauthenticated: "unauthenticated",
  permission_denied: "permission_denied",
  not_found: "not_found",
  invalid_argument: "invalid_argument",
  out_of_range: "invalid_argument",
  failed_precondition: "failed_precondition",
  already_exists: "failed_precondition",
  aborted: "aborted",
  canceled: "aborted",
  resource_exhausted: "resource_exhausted",
  unavailable: "unavailable",
  deadline_exceeded: "unavailable",
  unimplemented: "unavailable",
  internal: "unavailable",
  data_loss: "unavailable",
  unknown: "unavailable",
};

const BY_STATUS: Readonly<Record<number, ApiErrorCode>> = {
  400: "invalid_argument",
  401: "unauthenticated",
  403: "permission_denied",
  404: "not_found",
  409: "aborted",
  412: "failed_precondition",
  429: "resource_exhausted",
};

/** An `ApiError` that came over HTTP — keeps Encore's own code and the status for logging. */
export class HttpApiError extends ApiError {
  constructor(
    code: ApiErrorCode,
    message: string,
    details: readonly ApiFieldError[],
    /** Encore's code as sent (`already_exists`, `internal`, …), or `network`. */
    readonly encoreCode: string,
    /** HTTP status; 0 when the request never got an answer. */
    readonly status: number,
    /**
     * The stable machine code (`services/platform/service-kit/errors`), kept out of `details`. Recognised by its
     * shape, so a code newer than this build is kept too; with no copy for it, a screen shows the
     * server's message.
     */
    readonly errorCode?: string,
    /**
     * The details object as the service sent it (a service's own stable `code`, such as commerce's
     * `invoicing_entity_incomplete`, and its values, such as `missing`); null when there was none.
     */
    readonly extra: Readonly<Record<string, unknown>> | null = null,
  ) {
    super(code, message, details);
    this.name = "HttpApiError";
  }
}

/** Field errors ride in `details.fields` (`services/platform/service-kit`), or as a bare array. */
function fieldErrors(details: unknown): ApiFieldError[] {
  const list = Array.isArray(details)
    ? details
    : details &&
        typeof details === "object" &&
        Array.isArray((details as { fields?: unknown }).fields)
      ? (details as { fields: unknown[] }).fields
      : [];
  return list.flatMap((d) =>
    d &&
    typeof d === "object" &&
    typeof (d as ApiFieldError).field === "string" &&
    // The stable code rides as a pseudo field; it is not a field error. Recognised by its shape,
    // so a code newer than this build's list still never shows as a field error (the screen then
    // shows the server's message).
    !(
      (d as ApiFieldError).field === ERROR_CODE_FIELD &&
      hasErrorCodeShape((d as ApiFieldError).message)
    )
      ? [{ field: (d as ApiFieldError).field, message: String((d as ApiFieldError).message ?? "") }]
      : [],
  );
}

/** Anything a transport call threw → `ApiError`. Already-mapped errors pass through. */
export function toApiError(e: unknown): ApiError {
  if (e instanceof ApiError) return e;
  if (e instanceof EncoreAPIError) {
    const code = CODES[e.code] ?? BY_STATUS[e.status] ?? "unavailable";
    return new HttpApiError(
      code,
      e.message,
      fieldErrors(e.details),
      e.code,
      e.status,
      stableCodeIn(e.details),
      e.details && typeof e.details === "object" && !Array.isArray(e.details)
        ? (e.details as Record<string, unknown>)
        : null,
    );
  }
  const message = e instanceof Error ? e.message : "Network error";
  return new HttpApiError("unavailable", message || "Network error", [], "network", 0);
}

/** Encore codes that mean the server (or the contract) failed, not that the caller asked wrongly. */
const SERVER_FAULTS: ReadonlySet<string> = new Set([
  "internal",
  "data_loss",
  "unknown",
  "unimplemented",
]);

/**
 * Whether a failed request deserves an error report (backlog 1.3). An answer the member can act
 * on (no access, not found, invalid input, stale write, rate limit), an offline device, a
 * cancelled request, maintenance and a switched-off service are not faults; a server fault
 * (`internal`, `data_loss`, `unknown`, `unimplemented`) and anything that is not an `ApiError`
 * (a bug thrown while reading or mapping the answer) are.
 */
export function isReportableError(e: unknown): boolean {
  if (isNotAvailable(e) || isMaintenance(e)) return false;
  if (e instanceof HttpApiError) return SERVER_FAULTS.has(e.encoreCode);
  if (e instanceof ApiError) return false;
  if (typeof e === "object" && e !== null && (e as { name?: unknown }).name === "AbortError")
    return false;
  return true;
}
