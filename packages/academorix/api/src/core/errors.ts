/** Mirrors Encore's APIError codes so screens handle fixture and live errors identically. */
export type ApiErrorCode =
  | "unauthenticated"
  | "permission_denied"
  | "not_found"
  | "invalid_argument"
  | "failed_precondition"
  | "aborted"
  | "resource_exhausted"
  | "unavailable";

/** A field-level problem, e.g. `{ field: "guardians.0.email", message: "A valid email is required" }`. */
export interface ApiFieldError {
  field: string;
  message: string;
}

export class ApiError extends Error {
  constructor(
    readonly code: ApiErrorCode,
    message: string,
    /** Present on `invalid_argument` from draft validation, so forms can mark each field. */
    readonly details: readonly ApiFieldError[] = [],
  ) {
    super(message);
    this.name = "ApiError";
  }
}

export function isApiError(e: unknown, code?: ApiErrorCode): e is ApiError {
  return e instanceof ApiError && (code === undefined || e.code === code);
}

/**
 * The stable machine code of a failed request (backlog K1), for `error.code.<code>` copy: the
 * live client's `HttpApiError.errorCode` (read from the error's details). A 429 that carries none
 * is the shared rate limit, `rate_limited`. Undefined for anything else (fixture errors have none).
 */
export function stableErrorCode(e: unknown): string | undefined {
  if (!(e instanceof ApiError)) return undefined;
  const x = e as ApiError & { errorCode?: unknown; status?: unknown };
  if (typeof x.errorCode === "string" && /^[a-z][a-z0-9_]*$/.test(x.errorCode)) return x.errorCode;
  return x.status === 429 ? "rate_limited" : undefined;
}

/**
 * The request id a service put in an error's details (`requestId`), for "Request wwd-55e0" on an
 * error screen; undefined when the error has none (fixture errors, services that do not send one).
 * Only the live client's `HttpApiError.extra` can carry it.
 */
export function requestIdOf(e: unknown): string | undefined {
  if (!(e instanceof ApiError)) return undefined;
  const id = (e as ApiError & { extra?: { requestId?: unknown } | null }).extra?.requestId;
  return typeof id === "string" && /^[A-Za-z0-9_-]{6,64}$/.test(id) ? id : undefined;
}

/**
 * The next step a refusal points to (`nextStep` in the error's details), for a link beside the
 * message: `name_safeguarding_lead` when a give was refused because only the safeguarding lead role
 * confers the permission (ACA-2926, code `iam_you_cannot_give`). The server decides it; a screen
 * only shows the matching action. Undefined when the error carries none (fixture errors included).
 */
export function nextStepOf(e: unknown): "name_safeguarding_lead" | undefined {
  if (!(e instanceof ApiError)) return undefined;
  const step = (e as ApiError & { extra?: { nextStep?: unknown } | null }).extra?.nextStep;
  return step === "name_safeguarding_lead" ? step : undefined;
}

/**
 * The safeguarding leads a restricted case log names (ACA-3192, board SafetyMapP1 way 1): the
 * `leadNames` the server put in a refused `GET /safety/safeguarding/cases` (the leads whose reach
 * meets the caller's own nodes), for "To talk about a worry, contact …". Names only, never a case;
 * an empty list when the error carries none (fixture errors, iam down, another refusal).
 */
export function restrictedLeadsOf(e: unknown): readonly string[] {
  if (!(e instanceof ApiError) || e.code !== "permission_denied") return [];
  const names = (e as ApiError & { extra?: { leadNames?: unknown } | null }).extra?.leadNames;
  return Array.isArray(names)
    ? names.filter((n): n is string => typeof n === "string" && n.trim().length > 0).slice(0, 12)
    : [];
}

/** Why a switched-off service is off, in words a member can act on (keyed by Encore service). */
export const SERVICE_OFF_REASONS: Readonly<Record<string, string>> = {
  "person-registry": "Global ID links are switched off in this region.",
};

/**
 * A method refused without a request instead of answered from demo data: its Encore service is
 * switched off for this build (`service` set — the person registry until the data-residency
 * decision), or it has no endpoint at all. The message names which; retrying is pointless
 * (`isNotAvailable`). Apps translate `service` when they have copy for it.
 */
export class NotAvailableError extends ApiError {
  readonly service: string | null;
  constructor(what: string, service?: string) {
    super(
      "unavailable",
      service
        ? (SERVICE_OFF_REASONS[service] ?? `${what}: the ${service} service is switched off here.`)
        : `${what} has no endpoint on this server.`,
    );
    this.name = "NotAvailableError";
    this.service = service ?? null;
  }
}

export const isNotAvailable = (e: unknown): e is NotAvailableError =>
  e instanceof NotAvailableError;

/**
 * Refused without a request because the platform is in maintenance (spec 042, Requirement 1.3):
 * only the config calls go out until the status is `operational` again.
 */
export class MaintenanceError extends ApiError {
  constructor(message: string | null) {
    super("unavailable", message ?? "Academorix is down for maintenance.");
    this.name = "MaintenanceError";
  }
}

export const isMaintenance = (e: unknown): e is MaintenanceError => e instanceof MaintenanceError;

/**
 * Whether a failed read is worth retrying: a network hiccup is, an answer is not (the http
 * layer already retried 429 / 503). Use as react-query's `retry: shouldRetry`-style predicate.
 */
export function isRetryableError(e: unknown): boolean {
  if (isNotAvailable(e) || isMaintenance(e)) return false;
  if (!(e instanceof ApiError)) return true;
  return e.code === "unavailable" || e.code === "aborted";
}
