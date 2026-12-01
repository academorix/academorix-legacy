/*
 * The error model, the same as `@academorix/api` (which mirrors Encore's APIError codes), so a
 * screen handles a fixture error and a live error the same way. On the wire an error is the
 * platform's own: Encore's error JSON with the stable code in `details.fields` (ADR 0060, spec 7.2,
 * `./reason-codes.ts`). When the contract moves into `@academorix/api` this file is replaced by
 * that package's own export.
 */
import { ERROR_CODE_FIELD, hasErrorCodeShape, stableCodeIn } from "@academorix/domain";

import type { AuthStep, SessionEndReason, StepUpPurpose } from "../contracts/auth";
import { FAMILY_DEFAULT_CODES, reasonCode, reasonOfCode } from "./reason-codes";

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
     * A stable reason a screen may translate (`person_in_text`, `same_approver`, …). The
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
   * transport only (`apps/academorix/docs/src/internal/specs/oversight-api.md` 7.7).
   */
  declare retryHandled?: boolean;
  /**
   * The stable machine code the server sent (`details.fields[code]`): a code of the platform's
   * catalogue, or one newer than this build. `reason` is its Oversight word when it has one.
   * Set by `apiErrorFromWire` only; `errorToWire` falls back to the reason's code.
   */
  declare errorCode?: string;
}

export function isApiError(e: unknown, code?: ApiErrorCode): e is ApiError {
  return e instanceof ApiError && (code === undefined || e.code === code);
}

/** A method whose domain is switched to `http` before its endpoint exists. Retrying is pointless. */
export class NotAvailableError extends ApiError {
  /** `provider-side`: the call is the identity provider's conversation, not an endpoint of this API. */
  readonly why: "no-endpoint" | "provider-side";
  constructor(what: string) {
    super(
      "unavailable",
      what === "provider-side"
        ? "This step belongs to the sign-in host: the page redirects there (buildSignInRedirect)."
        : `${what} has no endpoint on this server yet.`,
    );
    this.name = "NotAvailableError";
    this.why = what === "provider-side" ? "provider-side" : "no-endpoint";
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

/** A field entry as the platform sends it, with the stable code of its own reason when it has one. */
export interface WireFieldEntry {
  field: string;
  message: string;
  /** The stable code of this one field's reason (`PortalReportRefusal`); the message stays the fallback. */
  code?: string;
  /** For an uploaded table: the line the problem is on (1 is the header). */
  row?: number;
  /** For an uploaded table: the column's header, as the file wrote it. */
  column?: string;
}

/** What `details` carries on a failed response, beside Encore's own `fields`. */
export interface WireDetails {
  /** Field errors, then the stable code as `{ field: "code", message: <code> }`. */
  fields?: readonly WireFieldEntry[];
  /** Repeats the `X-Request-Id` header. */
  requestId?: string;
  /** Seconds to wait, on a `429` and a `503` (also `Retry-After`). */
  retryAfter?: number;
}

/**
 * The body of every failed response, the platform's own (Encore's error JSON,
 * `services/platform/service-kit/errors.ts`): `{ code, message, details }`. `code` is Encore's coarse code, the
 * contract's family; `details` is `null` when there is nothing to add.
 */
export interface WireErrorBody {
  code: ApiErrorCode;
  message: string;
  details: WireDetails | null;
}

/** Encore's error codes (the body's `code`) onto the contract's families. */
const FAMILY_OF_ENCORE_CODE: Readonly<Record<string, ApiErrorCode>> = {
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

/**
 * The HTTP status Encore gives each family (its `ErrCode` table): `failed_precondition` is 400
 * like `invalid_argument` (the body's `code` tells them apart), `aborted` is 409. An Encore
 * `api()` cannot answer 412, so a stale revision is `aborted` 409 whether it came in the body or
 * in `If-Match`.
 */
export const STATUS_OF_FAMILY: Readonly<Record<ApiErrorCode, number>> = {
  unauthenticated: 401,
  permission_denied: 403,
  not_found: 404,
  invalid_argument: 400,
  failed_precondition: 400,
  aborted: 409,
  resource_exhausted: 429,
  unavailable: 503,
};

/** The family a status stands for when the body is not the platform's (a proxy's page, nothing). */
function familyOfStatus(status: number): ApiErrorCode {
  if (status === 401) return "unauthenticated";
  if (status === 403) return "permission_denied";
  if (status === 404) return "not_found";
  if (status === 400 || status === 422) return "invalid_argument";
  if (status === 409) return "aborted";
  if (status === 412) return "failed_precondition";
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

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/**
 * The typed error of a failed response (apps/academorix/docs/src/internal/specs/oversight-api.md, Wire protocol). A body in the
 * platform's shape (`{ code, message, details }`) decides the family by its `code`, the way
 * `@academorix/api` reads Encore; any other body (an HTML page from a proxy, plain text, nothing)
 * still gives a typed error from the status alone. The stable code in `details.fields[code]` is
 * kept as `errorCode` and turned into the Oversight `reason` its screens switch on; the field
 * errors, the request id and the seconds to wait are kept.
 */
export function apiErrorFromWire(
  status: number,
  body: unknown,
  headers: WireHeaders,
  now: number = Date.now(),
): ApiError {
  const b = isRecord(body) && typeof body.code === "string" ? body : undefined;
  const family = (b && FAMILY_OF_ENCORE_CODE[b.code as string]) || familyOfStatus(status);
  const details = b && isRecord(b.details) ? b.details : undefined;
  const entries: unknown[] = Array.isArray(details?.fields) ? details.fields : [];
  const fields: ApiFieldError[] = entries.flatMap((d) => {
    if (!isRecord(d) || typeof d.field !== "string" || typeof d.message !== "string") return [];
    // The stable code rides as a pseudo field; it is not a field error.
    if (d.field === ERROR_CODE_FIELD && hasErrorCodeShape(d.message)) return [];
    const reason = typeof d.code === "string" ? reasonOfCode(d.code) : undefined;
    return [
      {
        field: d.field,
        message: d.message,
        ...(reason ? { reason } : {}),
        ...(typeof d.row === "number" ? { row: d.row } : {}),
        ...(typeof d.column === "string" ? { column: d.column } : {}),
      },
    ];
  });
  const stable = stableCodeIn(details);
  const message =
    typeof b?.message === "string" && b.message
      ? b.message
      : family === "unavailable"
        ? "The server could not answer."
        : "The request failed.";
  const requestId =
    (typeof details?.requestId === "string" && details.requestId) ||
    headers.get("X-Request-Id") ||
    undefined;
  const retryAfterSeconds =
    family === "resource_exhausted" || family === "unavailable"
      ? ((typeof details?.retryAfter === "number" && details.retryAfter >= 0
          ? Math.ceil(details.retryAfter)
          : undefined) ?? retryAfterOf(headers.get("Retry-After"), now))
      : undefined;
  const error = new ApiError(
    family,
    message,
    fields,
    stable ? reasonOfCode(stable) : undefined,
    requestId,
    retryAfterSeconds,
  );
  if (stable) error.errorCode = stable;
  return error;
}

/** What a server answers for a failure: the status, its headers and the platform's body. */
export interface WireFailure {
  status: number;
  headers: Record<string, string>;
  body: WireErrorBody;
}

/**
 * The inverse of `apiErrorFromWire`: the status, headers and body a server sends for an
 * `ApiError` (apps/academorix/docs/src/internal/specs/oversight-api.md 7.2), the platform's own shape. The status is Encore's
 * for the family (`STATUS_OF_FAMILY`). The stable code is the error's `errorCode`, else its
 * reason's (`reasonCode`: the platform's code where one exists, else `oversight_<reason>`), else
 * the family's default, so every refusal names a code of the catalogue. `Retry-After` carries
 * `retryAfterSeconds`. `apiErrorFromWire(failure.status, failure.body, headers)` gives back an
 * equal error. The mock server and `services/oversight` both answer through this one mapping.
 */
export function errorToWire(error: ApiError, options: { requestId?: string } = {}): WireFailure {
  const requestId = error.requestId ?? options.requestId;
  const headers: Record<string, string> = {};
  if (requestId) headers["X-Request-Id"] = requestId;
  const waits =
    error.retryAfterSeconds !== undefined &&
    (error.code === "resource_exhausted" || error.code === "unavailable");
  const retryAfter = waits ? Math.max(0, Math.ceil(error.retryAfterSeconds!)) : undefined;
  if (retryAfter !== undefined) headers["Retry-After"] = String(retryAfter);
  const stable =
    error.errorCode ?? (error.reason ? reasonCode(error.reason) : FAMILY_DEFAULT_CODES[error.code]);
  const fields: WireFieldEntry[] = [
    ...error.details.map((d) => ({
      field: d.field,
      message: d.message,
      ...(d.reason ? { code: reasonCode(d.reason) } : {}),
      ...(d.row !== undefined ? { row: d.row } : {}),
      ...(d.column !== undefined ? { column: d.column } : {}),
    })),
    ...(stable ? [{ field: ERROR_CODE_FIELD, message: stable }] : []),
  ];
  const details: WireDetails = {
    ...(fields.length ? { fields } : {}),
    ...(requestId ? { requestId } : {}),
    ...(retryAfter !== undefined ? { retryAfter } : {}),
  };
  return {
    status: STATUS_OF_FAMILY[error.code],
    headers,
    body: {
      code: error.code,
      message: error.message,
      details: Object.keys(details).length ? details : null,
    },
  };
}

/*
 * The session's own errors (apps/academorix/docs/src/internal/specs/oversight-api.md 7.8). A 401 from any call means the person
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
  isApiError(e, "permission_denied") && e.reason === "reauth_required";

const STEP_UP_PURPOSES: readonly StepUpPurpose[] = [
  "named_record",
  "approval",
  "export_sensitive",
  "security_setting",
];

/**
 * A record that names a person needs a fresh confirmation through the authority's single sign-on
 * (`beginSsoStepUp`), then the same call again (board AuthRealmStates F).
 */
export const isSsoReauthRequired = (e: unknown): e is ApiError =>
  isApiError(e, "permission_denied") && e.reason === "sso_reauth_required";

/** The provider's label an `sso_reauth_required` answer names (its `provider` detail), if any. */
export function ssoReauthProvider(e: unknown): string | undefined {
  if (!isSsoReauthRequired(e)) return undefined;
  const found = e.details.find((d) => d.field === "provider")?.message;
  return found?.trim() ? found : undefined;
}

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
