import { ApiError, type ApiErrorCode, type ApiFieldError } from "../errors";
import { APIError as EncoreAPIError } from "../generated/encore-client";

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
  ) {
    super(code, message, details);
    this.name = "HttpApiError";
  }
}

/** Field errors ride in `details.fields` (`services/lib`), or as a bare array. */
function fieldErrors(details: unknown): ApiFieldError[] {
  const list = Array.isArray(details)
    ? details
    : details &&
        typeof details === "object" &&
        Array.isArray((details as { fields?: unknown }).fields)
      ? (details as { fields: unknown[] }).fields
      : [];
  return list.flatMap((d) =>
    d && typeof d === "object" && typeof (d as ApiFieldError).field === "string"
      ? [{ field: (d as ApiFieldError).field, message: String((d as ApiFieldError).message ?? "") }]
      : [],
  );
}

/** Anything a transport call threw → `ApiError`. Already-mapped errors pass through. */
export function toApiError(e: unknown): ApiError {
  if (e instanceof ApiError) return e;
  if (e instanceof EncoreAPIError) {
    const code = CODES[e.code] ?? BY_STATUS[e.status] ?? "unavailable";
    return new HttpApiError(code, e.message, fieldErrors(e.details), e.code, e.status);
  }
  const message = e instanceof Error ? e.message : "Network error";
  return new HttpApiError("unavailable", message || "Network error", [], "network", 0);
}
