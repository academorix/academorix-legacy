/*
 * The error model, the same as `@academorix/api` (which mirrors Encore's APIError codes), so a
 * screen handles a fixture error and a live error the same way. When the contract moves into
 * `@academorix/api` this file is replaced by that package's own export.
 */
import type { AuthStep, SessionEndReason, StepUpPurpose } from "../contracts/auth";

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
  /**
   * A stable reason for this one field, when the call types its field errors (the portal's report:
   * `PortalReportRefusal`). The message stays the fallback.
   */
  reason?: string;
  /** For an uploaded table: the line the problem is on (1 is the header). */
  row?: number;
  /** For an uploaded table: the column's header, as the file wrote it. */
  column?: string;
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
    /** The server's id of the failed call (`X-Request-Id`), so support can find it in the logs. */
    readonly requestId?: string,
    /** On `resource_exhausted` and `unavailable`: seconds to wait, from `Retry-After`. */
    readonly retryAfterSeconds?: number,
  ) {
    super(message);
    this.name = "ApiError";
  }

  /**
   * How many times the HTTP transport sent the call before this error (set by the transport only,
   * so a fixture error has none).
   */
  declare attempts?: number;
  /**
   * The HTTP transport owned the retry of this failure (a `GET` it retried until its limit, or one
   * it would not retry because `Retry-After` is too long): no second layer retries it. Set by the
   * transport only (`docs/specs/oversight-api.md` 7.7).
   */
  declare retryHandled?: boolean;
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

/**
 * The caller cancelled (an `AbortSignal` fired): leaving a screen, the Assistant's Stop, a closed
 * sheet. It is not an `ApiError` (it never came from the server) and not the contract's conflict
 * kind `aborted` (a stale revision). Nothing retries it and no screen shows it as a failure.
 */
export class CancelledError extends Error {
  readonly kind = "cancelled" as const;
  constructor(message = "The call was cancelled.") {
    super(message);
    this.name = "CancelledError";
  }
}

export const isCancelled = (e: unknown): e is CancelledError => e instanceof CancelledError;

/**
 * The call never got an answer: the network is down, the host did not answer, a proxy cut the
 * connection or the call timed out. Always `unavailable`, with `kind: "network"`.
 */
export class NetworkError extends ApiError {
  readonly kind = "network" as const;
  constructor(message = "The server could not be reached.", cause?: unknown) {
    super("unavailable", message);
    this.name = "NetworkError";
    if (cause !== undefined) (this as { cause?: unknown }).cause = cause;
  }
}

/** Wraps what `fetch` threw (a `TypeError` in browsers) as the typed network error. */
export function networkError(cause?: unknown): NetworkError {
  const message = cause instanceof Error && cause.message ? cause.message : undefined;
  return new NetworkError(
    message ? `The server could not be reached (${message}).` : undefined,
    cause,
  );
}

/**
 * Whether a failure is "the network" for a screen and for the retry policy alike: the typed
 * `NetworkError`, or a bare `TypeError` (what `fetch` throws when it cannot connect, before an
 * adapter wraps it). A cancelled call is neither.
 */
export function isNetworkError(e: unknown): boolean {
  return e instanceof NetworkError || (!isCancelled(e) && !isApiError(e) && e instanceof TypeError);
}

/**
 * Whether a failed read is worth retrying: a network hiccup is, an answer is not. The HTTP
 * transport retries a `GET` itself (`createTransport`); an error it marks `retryHandled` is final
 * here, so the two layers never multiply (react-query's `retry` rule, 7.7).
 */
export function isRetryableError(e: unknown): boolean {
  if (isCancelled(e) || isNotAvailable(e)) return false;
  if (e instanceof ApiError && e.retryHandled) return false;
  if (isNetworkError(e)) return true;
  if (!(e instanceof ApiError)) return true;
  return e.code === "unavailable" || e.code === "aborted";
}

/** What `apiErrorFromWire` reads of a response's headers (`Headers` satisfies it). */
export interface WireHeaders {
  get(name: string): string | null;
}

/** The body of every failed response: `{ error: { code, message, reason?, details?, requestId? } }`. */
export interface WireErrorBody {
  error: {
    code?: string;
    message?: string;
    reason?: string;
    details?: readonly {
      field?: unknown;
      message?: unknown;
      reason?: unknown;
      row?: unknown;
      column?: unknown;
    }[];
    requestId?: string;
  };
}

/** The code a status stands for. 409 and 412 may be refined to `aborted` by the body. Any other status is `unavailable`. */
function codeOfStatus(status: number): ApiErrorCode {
  if (status === 401) return "unauthenticated";
  if (status === 403) return "permission_denied";
  if (status === 404) return "not_found";
  if (status === 400 || status === 422) return "invalid_argument";
  if (status === 409 || status === 412) return "failed_precondition";
  if (status === 429) return "resource_exhausted";
  return "unavailable";
}

/** `Retry-After` is delta-seconds or an HTTP date; anything else is ignored. */
function retryAfterOf(value: string | null, now: number): number | undefined {
  if (!value) return undefined;
  const v = value.trim();
  if (/^\d+$/.test(v)) return Number(v);
  const at = Date.parse(v);
  return Number.isNaN(at) ? undefined : Math.max(0, Math.ceil((at - now) / 1000));
}

/**
 * The typed error of a failed response (docs/specs/oversight-api.md, Wire protocol). The status
 * decides the code; a body that names a known code of the same family may refine it (a 409 whose
 * body says `aborted` is a stale revision, any other 409 or 412 is `failed_precondition`). A
 * body that is not the envelope (an HTML page from a proxy, plain text, nothing) still gives a
 * typed error from the status alone. `reason`, `details` and the request id are kept.
 */
export function apiErrorFromWire(
  status: number,
  body: unknown,
  headers: WireHeaders,
  now: number = Date.now(),
): ApiError {
  const env = (body as Partial<WireErrorBody> | null | undefined)?.error;
  const e = env && typeof env === "object" ? env : undefined;
  let code = codeOfStatus(status);
  if (
    (status === 409 || status === 412) &&
    typeof e?.code === "string" &&
    (e.code === "aborted" || e.code === "failed_precondition")
  )
    code = e.code;
  const details: ApiFieldError[] = Array.isArray(e?.details)
    ? e.details.flatMap((d) =>
        d && typeof d.field === "string" && typeof d.message === "string"
          ? [
              {
                field: d.field,
                message: d.message,
                ...(typeof d.reason === "string" ? { reason: d.reason } : {}),
                ...(typeof d.row === "number" ? { row: d.row } : {}),
                ...(typeof d.column === "string" ? { column: d.column } : {}),
              },
            ]
          : [],
      )
    : [];
  const message =
    typeof e?.message === "string" && e.message
      ? e.message
      : code === "unavailable"
        ? "The server could not answer."
        : "The request failed.";
  const requestId =
    (typeof e?.requestId === "string" && e.requestId) || headers.get("X-Request-Id") || undefined;
  const retryAfterSeconds =
    code === "resource_exhausted" || code === "unavailable"
      ? retryAfterOf(headers.get("Retry-After"), now)
      : undefined;
  return new ApiError(
    code,
    message,
    details,
    typeof e?.reason === "string" ? e.reason : undefined,
    requestId,
    retryAfterSeconds,
  );
}

/** What a server answers for a failure: the status, its headers and the envelope body. */
export interface WireFailure {
  status: number;
  headers: Record<string, string>;
  body: WireErrorBody;
}

/**
 * The inverse of `apiErrorFromWire`: the status, headers and envelope a server sends for an
 * `ApiError` (docs/specs/oversight-api.md 7.2). The status decides the code, so `aborted` and
 * `failed_precondition` share 409 (and 412 when the call's `If-Match` is what failed: pass
 * `ifMatch`) and the body's `code` tells them apart. `Retry-After` carries `retryAfterSeconds`.
 * `apiErrorFromWire(failure.status, failure.body, headers)` gives back an equal error. The mock
 * server and `services/oversight` both answer through this one mapping.
 */
export function errorToWire(
  error: ApiError,
  options: { requestId?: string; ifMatch?: boolean } = {},
): WireFailure {
  const status =
    error.code === "unauthenticated"
      ? 401
      : error.code === "permission_denied"
        ? 403
        : error.code === "not_found"
          ? 404
          : error.code === "invalid_argument"
            ? 400
            : error.code === "failed_precondition"
              ? 409
              : error.code === "aborted"
                ? options.ifMatch
                  ? 412
                  : 409
                : error.code === "resource_exhausted"
                  ? 429
                  : 503;
  const requestId = error.requestId ?? options.requestId;
  const headers: Record<string, string> = {};
  if (requestId) headers["X-Request-Id"] = requestId;
  if (
    error.retryAfterSeconds !== undefined &&
    (error.code === "resource_exhausted" || error.code === "unavailable")
  )
    headers["Retry-After"] = String(Math.max(0, Math.ceil(error.retryAfterSeconds)));
  return {
    status,
    headers,
    body: {
      error: {
        code: error.code,
        message: error.message,
        ...(error.reason ? { reason: error.reason } : {}),
        ...(error.details.length ? { details: error.details.map((d) => ({ ...d })) } : {}),
        ...(requestId ? { requestId } : {}),
      },
    },
  };
}

/*
 * The session's own errors (docs/specs/oversight-api.md 7.8). A 401 from any call means the person
 * is signed out: the app shows sign-in in place and opens the same page after. The query client's
 * default `onError` (wired by the app) asks `isUnauthenticated` and refreshes the session query.
 */

/** Any call answered 401: nobody is signed in (or the session ended). */
export const isUnauthenticated = (e: unknown): e is ApiError => isApiError(e, "unauthenticated");

/** Why the session ended, when the 401 says; `undefined` for a plain one. */
export function sessionEndReason(e: unknown): SessionEndReason | undefined {
  if (!isUnauthenticated(e)) return undefined;
  return e.reason === "session_expired" ||
    e.reason === "session_idle" ||
    e.reason === "session_revoked"
    ? e.reason
    : undefined;
}

/** The call needs a step-up first (`beginStepUp`, `completeStepUp`), then the same call again. */
export const isReauthRequired = (e: unknown): e is ApiError =>
  isApiError(e, "failed_precondition") && e.reason === "reauth_required";

const STEP_UP_PURPOSES: readonly StepUpPurpose[] = [
  "named_record",
  "approval",
  "export_sensitive",
  "security_setting",
];

/** What the step-up is for, from a `reauth_required` answer (its `purpose` detail). */
export function reauthPurpose(e: unknown): StepUpPurpose | undefined {
  if (!isReauthRequired(e)) return undefined;
  const found = e.details.find((d) => d.field === "purpose")?.message;
  return STEP_UP_PURPOSES.find((p) => p === found);
}

/**
 * The sign-in step a 401 stands for, so the page that shows "Your session ended" draws it from the
 * same union as every other step. `null` for any error that is not a 401.
 */
export function authStepFromError(
  e: unknown,
): Extract<AuthStep, { step: "session_expired" }> | null {
  if (!isUnauthenticated(e)) return null;
  const reason = sessionEndReason(e);
  return {
    step: "session_expired",
    cause:
      reason === "session_idle" ? "idle" : reason === "session_revoked" ? "revoked" : "absolute",
  };
}
