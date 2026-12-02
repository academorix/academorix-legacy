/*
 * Stable machine-readable error codes. A 4xx from the API keeps Encore's coarse code (`not_found`,
 * `invalid_argument` …) and the human message, and adds one of these in
 * `details.fields[{ field: "code", message: <code> }]`, so a client can translate it
 * (`error.code.<code>` in the i18n catalogue, or in this package's public `errors` namespace,
 * src/modules/errors/errors.locale.ts, ACA-3070) whatever the English wording. Codes are
 * snake_case, never renamed, and added here before a service throws them (`services/platform/service-kit/errors.ts`).
 *
 * Changes (every rename of a code is recorded here, newest first):
 * - 30 Nov 2026, ACA-2630 (CTO Idris accepted the rename): `sso_step_up_required` became
 *   `sso_reauth_required`, the Oversight contract's own reason word, so server and client name a
 *   stale single sign-on confirmation alike. No client read the old code and no endpoint threw it
 *   (0 hits in services, packages, apps and docs; `services/oversight` has no named-record route
 *   yet, ACA-2880), so the never-rename rule was not broken in practice.
 */
import { ACADEMY_CARE_ERROR_CODES } from "./error-codes-academy-care.error";
import { OVERSIGHT_ERROR_CODES } from "./error-codes-oversight.error";
import { PLATFORM_ERROR_CODES } from "./error-codes-platform.error";
import { SERVICE_ERROR_CODES } from "./error-codes-services.error";
import { stableCodeIn } from "./error-code-shape.error";

// The shape, the pseudo field and the by-shape reader live apart from the catalogue, so a client
// can import them without shipping every code (error-code-shape.ts).
export {
  ERROR_CODE_FIELD,
  ERROR_CODE_SHAPE,
  hasErrorCodeShape,
  stableCodeIn,
} from "./error-code-shape.error";

export const ERROR_CODES = [
  // shared (services/platform/service-kit)
  "sign_in_required",
  "no_active_tenant",
  // a module switched off for the caller's academy (services/platform/service-kit/module-gate.ts makeModuleGate,
  // ACA-2583): the same flag answer the clients hide the module by
  "module_off",
  "missing_permission",
  "invalid_cursor",
  "invalid_date",
  "invalid_scope_path",
  "invalid_id",
  "invalid_input",
  "idempotency_key_required",
  "idempotency_key_invalid",
  "step_up_required",
  "step_up_authenticator_required",
  // AuthRealmStates F: a record that names a person needs a fresh single sign-on confirmation. The
  // Oversight contract's own reason word (routes.ts), so server and client name it alike (ACA-2630).
  "sso_reauth_required",
  // a second session asks for an emailed step-up code while the first one's is still live
  // (services/id/identity/src/modules/step_up/actions/step-up.action.ts, ID3): it is told to use that code or wait
  "identity_step_up_code_waiting_elsewhere",
  // a site offer's price is read for a day the caller must name (services/pay/commerce/src/modules/site/actions/site-offers.action.ts)
  "commerce_today_required",
  // operator authority (services/platform/service-kit/operator-authority.ts, lib/support-access.ts)
  "operator_step_up_required",
  "operator_reason_must_be_characters",
  "operator_capability_required",
  "operator_session_locked",
  "operator_session_expired",
  // ACA-2764: one second factor or no unused backup codes: Ops opens with two factors plus codes
  "operator_enrolment_incomplete",
  // the member session lock (services/platform/service-kit/principal-guard.ts, identity/session-lock.ts)
  "session_locked",
  // ACA-2769: a role changed since the session token was issued; the client rotates and retries
  "session_rotation_due",
  "api_key_not_allowed",
  "api_key_read_only",
  // background jobs (services/platform/service-kit/queued-jobs.ts, V3): `details` also carries the running job's id
  "job_already_running",
  "job_scope_locked",
  "read_only_auth",
  // audit
  "audit_action_unknown",
  "audit_retention_unknown",
  "audit_scope_outside_access",
  "audit_target_type_unknown",
  "audit_target_id_invalid",
  "audit_reason_required",
  "audit_event_not_found",
  // the AI activity view (ACA-2745, services/platform/audit/src/modules/audit/actions/ai-activity.ts)
  "audit_ai_kind_unknown",
  "audit_ai_channel_unknown",
  "audit_ai_person_invalid",
  "audit_ai_client_invalid",
  "audit_ai_activity_off",
  // the boards opened from sample matches, read back for the operator sample purge (sample-links.ts)
  "audit_at_most_matches_per_call",
  // the safeguarding lead's readmission view (ACA-2769 k2, services/platform/audit/src/modules/audit/actions/readmissions.ts)
  "audit_readmissions_safeguarding_lead_only",
  "audit_readmission_not_found",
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
  "wallet_kind_unsupported",
  "wallet_staff_only",
  // academy and care services (error-codes-academy-care.ts)
  ...ACADEMY_CARE_ERROR_CODES,
  // money, comms, coaching and insights services (error-codes-services.ts)
  ...SERVICE_ERROR_CODES,
  // platform services and the shared guards (error-codes-platform.ts)
  ...PLATFORM_ERROR_CODES,
  // Oversight, the authorities' command centre (error-codes-oversight.ts, ADR 0063)
  ...OVERSIGHT_ERROR_CODES,
] as const;

export type ErrorCode = (typeof ERROR_CODES)[number];

export function isErrorCode(v: unknown): v is ErrorCode {
  return typeof v === "string" && (ERROR_CODES as readonly string[]).includes(v);
}

/** The stable code carried in an error's `details`, if any, and only when the catalogue lists it. */
export function errorCodeOf(details: unknown): ErrorCode | undefined {
  const code = stableCodeIn(details);
  return isErrorCode(code) ? code : undefined;
}
