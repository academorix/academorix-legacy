import { uiText } from "@/components/platform/notify";
import {
  isApiError,
  isNotAvailable,
  isReadOnlyError,
  planLimitKind,
  type ApiErrorCode,
} from "@academorix/api";
import type { PlanLimitKind } from "@academorix/domain";
import type { HttpError } from "@refinedev/core";

/*
 * ApiError (Encore's error codes, mapped by the http client) → Refine's HttpError.
 * The original code rides along as `code` so screens can still branch on it
 * (`aborted` = someone else changed the record first).
 */

const STATUS: Readonly<Record<ApiErrorCode, number>> = {
  unauthenticated: 401,
  permission_denied: 403,
  not_found: 404,
  invalid_argument: 400,
  failed_precondition: 412,
  aborted: 409,
  resource_exhausted: 429,
  unavailable: 503,
};

export interface ConsoleHttpError extends HttpError {
  code: ApiErrorCode | "unknown";
  /** Set when the academy's plan refused the write (show the upgrade prompt). */
  planLimit?: PlanLimitKind | null;
  /** Set when the academy is read-only (trial ended, no plan): show "Choose a plan". */
  readOnly?: true;
  /** The backend doesn't serve this yet (strict builds): "not available yet", no retry. */
  notAvailable?: true;
}

/** The sentence a failed write shows. */
export function describeError(e: unknown): string {
  if (isApiError(e, "aborted"))
    return uiText(
      "console.error.conflict.body",
      "This record changed while you were working — reload and try again.",
    );
  if (isApiError(e, "permission_denied"))
    return uiText("console.error.permission.body", "Your role can't make this change.");
  if (isApiError(e)) return e.message;
  if (isHttpError(e)) return e.message;
  return uiText("console.error.server.body", "Something went wrong. Try again.");
}

export function isHttpError(e: unknown): e is ConsoleHttpError {
  return typeof e === "object" && e !== null && "statusCode" in e && "message" in e;
}

export function toHttpError(e: unknown): ConsoleHttpError {
  if (isHttpError(e)) return e;
  if (isApiError(e))
    return {
      code: e.code,
      statusCode: STATUS[e.code],
      message: describeError(e),
      planLimit: planLimitKind(e),
      ...(isReadOnlyError(e) ? { readOnly: true as const } : {}),
      ...(isNotAvailable(e) ? { notAvailable: true as const } : {}),
    };
  return { code: "unknown", statusCode: 500, message: describeError(e) };
}

/** Run an API call and rethrow any failure as a Refine HttpError. */
export async function mapped<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (e) {
    throw toHttpError(e);
  }
}
