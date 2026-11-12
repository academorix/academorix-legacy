/*
 * Stable machine-readable error codes. A 4xx from the API keeps Encore's coarse code (`not_found`,
 * `invalid_argument` …) and the human message, and adds one of these in
 * `details.fields[{ field: "code", message: <code> }]`, so a client can translate it
 * (`error.code.<code>` in the i18n catalogue) whatever the English wording. Codes are
 * snake_case, never renamed, and added here before a service throws them (`services/lib/errors.ts`).
 */
import { ACADEMY_CARE_ERROR_CODES } from "./error-codes-academy-care";
import { PLATFORM_ERROR_CODES } from "./error-codes-platform";
import { SERVICE_ERROR_CODES } from "./error-codes-services";

export const ERROR_CODE_FIELD = "code";

export const ERROR_CODES = [
  // shared (services/lib)
  "sign_in_required",
  "no_active_tenant",
  "missing_permission",
  "invalid_cursor",
  "invalid_date",
  "invalid_scope_path",
  "invalid_id",
  "invalid_input",
  "idempotency_key_required",
  "idempotency_key_invalid",
  "step_up_required",
  "api_key_not_allowed",
  "api_key_read_only",
  // background jobs (services/lib/queued-jobs.ts, V3): `details` also carries the running job's id
  "job_already_running",
  "job_scope_locked",
  // audit
  "audit_action_unknown",
  "audit_retention_unknown",
  "audit_scope_outside_access",
  "audit_target_type_unknown",
  "audit_target_id_invalid",
  "audit_reason_required",
  "audit_event_not_found",
  // webhooks
  "webhook_endpoint_not_found",
  "webhook_delivery_not_found",
  "webhook_description_too_long",
  "webhook_url_invalid",
  "webhook_events_invalid",
  "webhook_endpoint_limit",
  "webhook_endpoint_disabled",
  "webhook_status_unknown",
  // wallet
  "wallet_athlete_id_invalid",
  "wallet_locale_unsupported",
  "wallet_no_root_scope",
  "wallet_athlete_not_found",
  "wallet_pass_id_invalid",
  "wallet_pass_not_found",
  // academy and care services (error-codes-academy-care.ts)
  ...ACADEMY_CARE_ERROR_CODES,
  // money, comms, coaching and insights services (error-codes-services.ts)
  ...SERVICE_ERROR_CODES,
  // platform services and the shared guards (error-codes-platform.ts)
  ...PLATFORM_ERROR_CODES,
] as const;

export type ErrorCode = (typeof ERROR_CODES)[number];

export function isErrorCode(v: unknown): v is ErrorCode {
  return typeof v === "string" && (ERROR_CODES as readonly string[]).includes(v);
}

/**
 * The shape every stable code has: snake_case with at least one underscore. A real form field
 * named `code` never sends a message of this shape (a reply-to code's "wait" / "format" /
 * "mismatch", a discount code's sentence, "auth.twoFactor.invalid"), so a client can tell the
 * stable-code pseudo field apart even for a code newer than its bundled list.
 */
export const ERROR_CODE_SHAPE = /^[a-z][a-z0-9]*_[a-z0-9_]+$/;

/** Whether a `{ field: "code" }` message is a stable code (known to this build or not). */
export function hasErrorCodeShape(v: unknown): v is string {
  return typeof v === "string" && ERROR_CODE_SHAPE.test(v);
}

/** The stable code carried in an error's `details`, if any. */
export function errorCodeOf(details: unknown): ErrorCode | undefined {
  const list = Array.isArray(details)
    ? details
    : details &&
        typeof details === "object" &&
        Array.isArray((details as { fields?: unknown }).fields)
      ? (details as { fields: unknown[] }).fields
      : [];
  for (const d of list) {
    const f = d as { field?: unknown; message?: unknown };
    if (f && f.field === ERROR_CODE_FIELD && isErrorCode(f.message)) return f.message;
  }
  return undefined;
}
