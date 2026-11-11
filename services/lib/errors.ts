import { InvalidInputError } from "@academorix/domain";
import { InvalidIdError, NoTenantError } from "@academorix/db";
import { APIError } from "encore.dev/api";
import { error as logError } from "encore.dev/log";

/*
 * Maps library errors onto stable API errors. A malformed or wrong-kind id is
 * `invalid_argument` before any query runs; a row outside the caller's tenant is simply not
 * found (RLS + the tenant filter return nothing), never `permission_denied`.
 */
export function toApiError(e: unknown): unknown {
  if (e instanceof APIError) return e;
  if (e instanceof InvalidInputError) return APIError.invalidArgument(e.message);
  if (e instanceof Error && e.message === "Invalid audit cursor")
    return APIError.invalidArgument("invalid cursor");
  if (e instanceof RangeError && e.message === "Invalid time value")
    return APIError.invalidArgument(
      "a date or time is not valid; use ISO format like 2026-09-01T10:00:00Z",
    );
  if (e instanceof InvalidIdError) return APIError.invalidArgument(e.message);
  if (e instanceof NoTenantError)
    return APIError.failedPrecondition("no active tenant; switch tenant first");
  if (e instanceof Error && e.message === "Invalid cursor")
    return APIError.invalidArgument("invalid cursor");
  if (e instanceof Error && e.message === "Not a valid scope path")
    return APIError.invalidArgument("invalid scope path");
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
