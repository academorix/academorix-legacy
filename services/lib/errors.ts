import { ERROR_CODE_FIELD, InvalidInputError, type ErrorCode } from "@academorix/domain";
import { InvalidIdError, NoTenantError } from "@academorix/db";
import { APIError } from "encore.dev/api";

/** Adds a stable machine-readable code (the shared catalogue) to an error; message and status stay. */
export function withCode(e: APIError, code: ErrorCode): APIError {
  const prev = (e.details ?? {}) as { fields?: unknown[] };
  return e.withDetails({
    ...prev,
    fields: [...(prev.fields ?? []), { field: ERROR_CODE_FIELD, message: code }],
  });
}

/** `APIError.<kind>(message)` carrying a stable code: `coded.notFound("audit_event_not_found", "…")`. */
export const coded = {
  invalidArgument: (code: ErrorCode, message: string) =>
    withCode(APIError.invalidArgument(message), code),
  notFound: (code: ErrorCode, message: string) => withCode(APIError.notFound(message), code),
  permissionDenied: (code: ErrorCode, message: string) =>
    withCode(APIError.permissionDenied(message), code),
  failedPrecondition: (code: ErrorCode, message: string) =>
    withCode(APIError.failedPrecondition(message), code),
  unauthenticated: (code: ErrorCode, message: string) =>
    withCode(APIError.unauthenticated(message), code),
  alreadyExists: (code: ErrorCode, message: string) =>
    withCode(APIError.alreadyExists(message), code),
};

/*
 * Maps library errors onto stable API errors. A malformed or wrong-kind id is
 * `invalid_argument` before any query runs; a row outside the caller's tenant is simply not
 * found (RLS + the tenant filter return nothing), never `permission_denied`.
 */
export function toApiError(e: unknown): unknown {
  if (e instanceof APIError) return e;
  if (e instanceof InvalidInputError) return coded.invalidArgument("invalid_input", e.message);
  if (e instanceof Error && e.message === "Invalid audit cursor")
    return coded.invalidArgument("invalid_cursor", "invalid cursor");
  if (e instanceof RangeError && e.message === "Invalid time value")
    return coded.invalidArgument(
      "invalid_date",
      "a date or time is not valid; use ISO format like 2026-09-01T10:00:00Z",
    );
  if (e instanceof InvalidIdError) return coded.invalidArgument("invalid_id", e.message);
  if (e instanceof NoTenantError)
    return coded.failedPrecondition("no_active_tenant", "no active tenant; switch tenant first");
  if (e instanceof Error && e.message === "Invalid cursor")
    return coded.invalidArgument("invalid_cursor", "invalid cursor");
  if (e instanceof Error && e.message === "Not a valid scope path")
    return coded.invalidArgument("invalid_scope_path", "invalid scope path");
  return e;
}

/** Run a handler body, translating library errors. */
export async function guard<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (e) {
    throw toApiError(e);
  }
}
