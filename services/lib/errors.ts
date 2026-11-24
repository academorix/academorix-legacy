import { ERROR_CODE_FIELD, InvalidInputError, type ErrorCode } from "@academorix/domain";
import { InvalidIdError, NoTenantError } from "@academorix/db";
import { APIError } from "encore.dev/api";
import { error as logError } from "encore.dev/log";

import { applyRuntimeMemoryPolicy } from "./runtime-memory";

// Every service imports this module: the one place the process-wide memory policy is applied.
applyRuntimeMemoryPolicy();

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
  /** A conflict the caller resolves by reloading (409, `aborted`). */
  aborted: (code: ErrorCode, message: string) => withCode(APIError.aborted(message), code),
  /** A limit or quota reached (429, `resource_exhausted`). */
  resourceExhausted: (code: ErrorCode, message: string) =>
    withCode(APIError.resourceExhausted(message), code),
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

/**
 * What the server log gets for an error that reaches the client as a bare `internal`: the class,
 * the message, a few database fields and the stack. Never a request body or a row value (a
 * driver's `detail` carries values, so it is left out; stacks hold file paths only).
 */
export function describeUnknownError(e: unknown): Record<string, unknown> {
  const clip = (v: unknown, n: number) => String(v ?? "").slice(0, n);
  if (!(e instanceof Error)) return { errorClass: typeof e, errorMessage: clip(e, 300) };
  const pg = e as Error & { code?: unknown; constraint?: unknown; table?: unknown };
  const cause = (e as Error & { cause?: unknown }).cause;
  return {
    errorClass: e.constructor?.name || e.name,
    errorMessage: clip(e.message, 500),
    ...(e instanceof APIError ? { apiCode: e.code } : {}),
    ...(!(e instanceof APIError) && pg.code !== undefined ? { dbCode: clip(pg.code, 40) } : {}),
    ...(pg.constraint ? { dbConstraint: clip(pg.constraint, 120) } : {}),
    ...(pg.table ? { dbTable: clip(pg.table, 120) } : {}),
    ...(cause instanceof Error
      ? {
          causeClass: cause.constructor?.name || cause.name,
          causeMessage: clip(cause.message, 300),
        }
      : {}),
    stack: clip(e.stack, 4000),
  };
}

/** True when the client will see only "an internal error occurred" for this error. */
function isBareInternal(e: unknown): boolean {
  return !(e instanceof APIError) || e.code === "internal";
}

/** Log the real cause of an error the client sees only as `internal` (never throws). */
export function logInternal(e: unknown, where?: string): void {
  try {
    if (isBareInternal(e))
      logError("request failed with an internal error", { where, ...describeUnknownError(e) });
  } catch {
    /* logging never changes the answer */
  }
}

/** Run a handler body, translating library errors; an unknown error is logged with its cause. */
export async function guard<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (e) {
    const mapped = toApiError(e);
    logInternal(mapped);
    throw mapped;
  }
}

/**
 * A reason a person may read for one failed row of a bulk import: an API error's own sentence
 * (written to be acted on), else a generic one. The real cause of anything else is logged.
 */
export function rowFailureReason(e: unknown, where: string): string {
  const err = toApiError(e);
  if (err instanceof APIError && err.code !== "internal") return err.message;
  logInternal(err, where);
  return "Something went wrong on our side. Run the import again to retry this row.";
}
