import { InvalidInputError } from "@academorix/domain";
import { InvalidIdError, NoTenantError } from "@academorix/db";
import { APIError } from "encore.dev/api";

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

/** Run a handler body, translating library errors. */
export async function guard<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (e) {
    throw toApiError(e);
  }
}
