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

let localize: (text: string) => string = (text) => text;

/**
 * Apps install their UI language's server-text translator (`localizeServerText` over the
 * `server` catalogs, `@academorix/i18n`): every `ApiError` message and field detail then reads in
 * that language. The English stays on `sourceMessage` for logs and error reports.
 */
export function setApiErrorLocalizer(fn: ((text: string) => string) | null): void {
  localize = fn ?? ((text) => text);
}

export class ApiError extends Error {
  /** The server's own (English) sentence, before localisation. */
  readonly sourceMessage: string;
  /** Present on `invalid_argument` from draft validation, so forms can mark each field. */
  readonly details: readonly ApiFieldError[];
  constructor(
    readonly code: ApiErrorCode,
    message: string,
    details: readonly ApiFieldError[] = [],
  ) {
    super(localize(message));
    this.name = "ApiError";
    this.sourceMessage = message;
    this.details = details.map((d) => ({ ...d, message: localize(d.message) }));
  }
}

export function isApiError(e: unknown, code?: ApiErrorCode): e is ApiError {
  return e instanceof ApiError && (code === undefined || e.code === code);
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
