import type { ErrorCode } from "@academorix/domain";

import type { ApiErrorCode } from "./errors";

/*
 * OVERSIGHT'S REASONS ON THE PLATFORM'S WIRE. A failed call answers in the platform's own shape:
 * Encore's error JSON, with a stable machine code in `details.fields[{ field: "code", message }]`
 * (`ERROR_CODE_FIELD`, `services/platform/service-kit/errors.ts`). Oversight's screens translate a `reason` word
 * (`same_approver`, `person_in_text`); on the wire that word is a stable code of the platform's
 * catalogue (`ERROR_CODES` in `@academorix/domain`), so a client of either product reads one kind
 * of error:
 *
 * - a reason that means what an existing platform code means is that code (`reauth_required` is
 *   `step_up_required`);
 * - every other reason is the code `oversight_<reason>` (snake_case, the platform's shape:
 *   `ERROR_CODE_SHAPE`), registered in the catalogue as `OVERSIGHT_ERROR_CODES`
 *   (`error-codes-oversight.ts` in `@academorix/domain`, `apps/academorix/docs/src/internal/specs/oversight-error-codes.md`).
 *   A client still keeps a code it does not know (newer than its build) and shows the server's
 *   message.
 *
 * The mapping is one to one in both directions, so the client turns a code back into the reason
 * its screens switch on. Pure: no catalogue is imported at run time (it holds two thousand codes).
 */

/**
 * Every reason Oversight answers with, and the families (`ApiErrorCode`) it is sent under. Found
 * in the fixture, the transport and the contract; `core.reason-codes.test.ts` fails when a
 * reason the fixture raises is missing here.
 */
export const OVERSIGHT_REASON_FAMILIES: Readonly<Record<string, readonly ApiErrorCode[]>> = {
  academy_exists: ["failed_precondition"],
  agent_busy: ["failed_precondition"],
  agent_unavailable: ["failed_precondition"],
  already_accepted: ["failed_precondition"],
  already_added: ["failed_precondition"],
  already_answered: ["failed_precondition"],
  already_applied: ["failed_precondition"],
  already_asked: ["failed_precondition"],
  already_confirmed: ["failed_precondition"],
  already_connected: ["failed_precondition"],
  already_contacted: ["failed_precondition"],
  already_decided: ["failed_precondition"],
  already_discarded: ["failed_precondition"],
  already_dismissed: ["failed_precondition"],
  already_done: ["failed_precondition"],
  already_ended: ["failed_precondition"],
  already_governed: ["failed_precondition"],
  already_invited: ["failed_precondition"],
  already_linked: ["failed_precondition"],
  already_on_map: ["failed_precondition"],
  already_recorded: ["failed_precondition"],
  already_reminded: ["failed_precondition"],
  already_replied: ["failed_precondition"],
  already_requested: ["failed_precondition"],
  already_running: ["failed_precondition"],
  already_scheduled: ["failed_precondition"],
  already_started: ["failed_precondition"],
  already_testing: ["failed_precondition"],
  already_waiting: ["failed_precondition"],
  appeal_exists: ["failed_precondition"],
  approval_closed: ["failed_precondition"],
  approval_expired: ["failed_precondition"],
  approval_pending: ["failed_precondition"],
  approver_not_allowed: ["failed_precondition"],
  approver_required: ["failed_precondition"],
  assignee_out_of_reach: ["failed_precondition"],
  assistant_off: ["failed_precondition"],
  assistant_rate_limit: ["resource_exhausted"],
  audience_fixed: ["failed_precondition"],
  bad_header: ["invalid_argument"],
  bad_range: ["invalid_argument"],
  bad_response: ["unavailable"],
  bad_signature: ["permission_denied"],
  beta_code_required: ["permission_denied"],
  call_not_open: ["failed_precondition"],
  call_not_ringing: ["failed_precondition"],
  cancelled: ["failed_precondition"],
  case_closed: ["failed_precondition"],
  case_exists: ["failed_precondition"],
  checksum_mismatch: ["failed_precondition"],
  code_invalid: ["permission_denied"],
  csrf: ["permission_denied"],
  document_removed: ["failed_precondition"],
  domain_taken: ["failed_precondition"],
  duplicate_rows: ["invalid_argument"],
  ended: ["failed_precondition"],
  expired: ["failed_precondition", "permission_denied"],
  failed: ["failed_precondition"],
  file_failed: ["failed_precondition"],
  file_in_use: ["failed_precondition"],
  file_rejected: ["failed_precondition"],
  file_type: ["invalid_argument"],
  hard_bounce: ["failed_precondition"],
  idempotency_key_reused: ["failed_precondition"],
  inspector_busy: ["failed_precondition"],
  inspector_on_leave: ["failed_precondition"],
  invalid_filter: ["invalid_argument"],
  invitation_not_accepted: ["failed_precondition"],
  invitation_open: ["failed_precondition"],
  invitation_used: ["failed_precondition"],
  items_unanswered: ["failed_precondition"],
  key_not_active: ["failed_precondition"],
  last_holder: ["failed_precondition"],
  lead_already_named: ["failed_precondition"],
  link_required: ["failed_precondition"],
  names_not_accepted: ["failed_precondition"],
  no_bytes: ["failed_precondition"],
  no_draft: ["failed_precondition"],
  no_lead: ["failed_precondition"],
  no_licence_yet: ["failed_precondition"],
  no_money_permission: ["permission_denied"],
  no_object: ["not_found"],
  no_pathway: ["failed_precondition"],
  no_recipients: ["failed_precondition"],
  no_route: ["not_found"],
  no_threshold: ["failed_precondition"],
  no_upload: ["not_found"],
  not_an_approver: ["failed_precondition"],
  not_an_invitation: ["failed_precondition"],
  not_answered: ["failed_precondition"],
  not_asked: ["failed_precondition", "invalid_argument"],
  not_awaiting_approval: ["failed_precondition"],
  not_blocked: ["failed_precondition"],
  not_clean: ["failed_precondition"],
  not_confirmable: ["failed_precondition"],
  not_connected: ["failed_precondition"],
  not_directory: ["invalid_argument"],
  not_expired: ["failed_precondition"],
  not_failed: ["failed_precondition"],
  not_in_progress: ["failed_precondition"],
  not_late: ["failed_precondition"],
  not_linked: ["failed_precondition"],
  not_open: ["failed_precondition"],
  not_ready: ["failed_precondition"],
  not_refused: ["failed_precondition"],
  not_requester: ["permission_denied"],
  not_sent: ["failed_precondition"],
  not_shared: ["failed_precondition"],
  not_started: ["failed_precondition"],
  not_today: ["failed_precondition"],
  not_waiting: ["failed_precondition"],
  not_your_step: ["permission_denied"],
  nothing_changed: ["invalid_argument"],
  nothing_to_approve: ["failed_precondition"],
  nothing_to_change: ["failed_precondition"],
  nothing_to_confirm: ["failed_precondition"],
  nothing_to_publish: ["failed_precondition"],
  nothing_to_reuse: ["failed_precondition"],
  nothing_waiting: ["failed_precondition"],
  notice_too_short: ["invalid_argument"],
  out_of_period: ["invalid_argument"],
  own_account: ["failed_precondition"],
  own_photo: ["permission_denied"],
  own_request: ["failed_precondition"],
  owner_not_allowed: ["failed_precondition"],
  owner_only: ["permission_denied"],
  passkey_limit: ["failed_precondition"],
  person_in_photo: ["invalid_argument"],
  person_in_text: ["invalid_argument"],
  photo_refused: ["failed_precondition", "invalid_argument"],
  presence_refused: ["failed_precondition"],
  projection_needed: ["failed_precondition"],
  provider_down: ["failed_precondition"],
  publication_pending: ["failed_precondition"],
  quote_accepted: ["failed_precondition"],
  read_only: ["permission_denied"],
  principal_not_allowed: ["not_found"],
  authority_principal_required: ["not_found"],
  reauth_required: ["failed_precondition"],
  sso_reauth_required: ["permission_denied"],
  rebind_required: ["failed_precondition"],
  record_not_found: ["failed_precondition"],
  request_in_progress: ["failed_precondition"],
  resend_too_soon: ["resource_exhausted"],
  same_approver: ["failed_precondition"],
  scan_pending: ["failed_precondition"],
  scan_timeout: ["unavailable"],
  scope_not_allowed: ["failed_precondition"],
  senior_approver_required: ["failed_precondition"],
  second_factor_required: ["failed_precondition"],
  session_expired: ["unauthenticated"],
  session_idle: ["unauthenticated"],
  session_revoked: ["unauthenticated"],
  setup_finished: ["failed_precondition"],
  sign_in_rate_limit: ["resource_exhausted"],
  size_mismatch: ["failed_precondition"],
  stale_revision: ["aborted"],
  state_expired: ["failed_precondition"],
  statutory_rule: ["failed_precondition"],
  step_not_allowed: ["failed_precondition"],
  step_not_appealable: ["failed_precondition"],
  still_reading: ["failed_precondition"],
  suppression_violation: ["failed_precondition"],
  too_large: ["invalid_argument"],
  too_long: ["failed_precondition"],
  too_many_exports: ["resource_exhausted"],
  too_many_keys: ["failed_precondition"],
  too_many_uploads: ["resource_exhausted"],
  totals_mismatch: ["invalid_argument"],
  unknown_column: ["invalid_argument"],
  unknown_filter: ["invalid_argument"],
  unknown_language: ["invalid_argument"],
  unknown_purpose: ["invalid_argument"],
  unknown_surface: ["invalid_argument"],
  unsafe_content: ["invalid_argument"],
  unsupported_format: ["invalid_argument"],
  unsupported_type: ["invalid_argument"],
  use_directory: ["failed_precondition"],
  visit_closed: ["failed_precondition"],
  waiting_for_information: ["failed_precondition"],
  weights_sum: ["invalid_argument"],
  wrong_purpose: ["invalid_argument"],
  wrong_status: ["failed_precondition"],
  // The inspection spine (OVERSIGHT-INSPECTION-IMPACT.md wave 1).
  already_paused: ["failed_precondition"],
  assertion_invalid: ["permission_denied"],
  challenge_expired: ["failed_precondition"],
  challenge_used: ["failed_precondition"],
  code_attempts: ["failed_precondition"],
  code_not_confirmed: ["failed_precondition"],
  conflict_of_interest: ["failed_precondition"],
  detail_not_accepted: ["invalid_argument"],
  device_not_bound: ["failed_precondition"],
  evidence_missing: ["failed_precondition"],
  evidence_required: ["failed_precondition"],
  finding_missing: ["failed_precondition"],
  inspector_known: ["failed_precondition"],
  integrity_missing: ["failed_precondition"],
  module_already_in: ["invalid_argument"],
  module_not_addable: ["invalid_argument"],
  module_not_in_pack: ["invalid_argument"],
  module_not_removable: ["invalid_argument"],
  module_unknown: ["invalid_argument"],
  not_closed: ["failed_precondition"],
  not_paused: ["failed_precondition"],
  not_submitted: ["failed_precondition"],
  pack_version_mismatch: ["failed_precondition"],
  place_not_confirmed: ["failed_precondition"],
  proof_picture_used: ["failed_precondition"],
  reason_missing: ["failed_precondition"],
  safety_unconfirmed: ["failed_precondition"],
  severity_below_pack: ["invalid_argument"],
  simulated_proof_only: ["failed_precondition"],
  text_not_accepted: ["invalid_argument"],
  too_many_attempts: ["resource_exhausted"],
  too_many_in_a_row: ["failed_precondition"],
  visit_paused: ["failed_precondition"],
  visit_reassigned: ["failed_precondition"],
  window_closed: ["failed_precondition"],
  wrong_kind: ["invalid_argument"],
};

/** Every reason, sorted. */
export const OVERSIGHT_REASONS: readonly string[] = Object.keys(OVERSIGHT_REASON_FAMILIES).sort();

/**
 * The reasons that mean what a code of the platform's catalogue already means: they are sent as
 * that code and not as a proposal. (`ErrorCode` is the catalogue's own type, so a code that is
 * not in it does not compile.)
 */
export const PLATFORM_REASON_CODES = {
  /** The last step-up is older than the window: `services/platform/service-kit/step-up.ts` (`requireFreshSecondFactor`, 10 minutes). */
  reauth_required: "step_up_required",
  /**
   * A record that names a person needs a fresh single sign-on confirmation (board AuthRealmStates
   * F): `services/platform/service-kit/step-up.ts` (`requireFreshSsoStepUp`, 10 minutes).
   */
  sso_reauth_required: "sso_reauth_required",
} as const satisfies Readonly<Record<string, ErrorCode>>;

/**
 * The sign-in session's own codes (`error-codes-platform.ts`, `services/platform/service-kit/principal-guard.ts` and
 * `authz.ts`), in the catalogue, so a code that is not there does not compile.
 *
 * - `second_factor_required` is `realm_second_factor_required` (`failed_precondition`): the authority
 *   requires a second factor and the session has none yet; only personal endpoints answer until a step-up.
 * - `principal_not_allowed` (`not_found`): an authority session on a non-authority endpoint.
 * - `authority_principal_required` (`not_found`): a non-official on an Oversight endpoint.
 *
 * The last two are non-leaking `not_found`s: a screen shows the plain "not found", never the reason.
 */
export const SIGN_IN_SESSION_REASON_CODES = {
  second_factor_required: "realm_second_factor_required",
  principal_not_allowed: "principal_not_allowed",
  authority_principal_required: "authority_principal_required",
} as const satisfies Readonly<Record<string, ErrorCode>>;

/** The prefix of a proposed code: the service's name, as every service's codes carry theirs. */
export const OVERSIGHT_CODE_PREFIX = "oversight_";

/** The stable code a reason is sent as: the platform's where one exists, else `oversight_<reason>`. */
export function reasonCode(reason: string): string {
  return (
    (PLATFORM_REASON_CODES as Readonly<Record<string, string>>)[reason] ??
    (SIGN_IN_SESSION_REASON_CODES as Readonly<Record<string, string>>)[reason] ??
    `${OVERSIGHT_CODE_PREFIX}${reason}`
  );
}

/**
 * Reason to stable code, for every reason Oversight answers with (`OVERSIGHT_REASONS`): the
 * platform's code where one exists, else the proposed `oversight_<reason>`.
 */
export const OVERSIGHT_REASON_CODES: Readonly<Record<string, string>> = Object.fromEntries(
  OVERSIGHT_REASONS.map((reason) => [reason, reasonCode(reason)]),
);

/** The `oversight_<reason>` codes: registered in the catalogue as part of `OVERSIGHT_ERROR_CODES`. */
export const OVERSIGHT_PROPOSED_CODES: readonly string[] = OVERSIGHT_REASONS.map(reasonCode)
  .filter((code) => code.startsWith(OVERSIGHT_CODE_PREFIX))
  .sort();

/**
 * What the sign-in session's identity service answers with (confirmed on its local instance, 16 Nov
 * 2026: `GET /identity/authority/me`, `POST /identity/me/step-up`, the 401 of an ended session), read
 * into the words Oversight's screens switch on. Inbound only: Oversight never sends these. The wire
 * has no more than the code, so `identity_session_ended` (the realm's policy ended the session:
 * the idle or absolute limit, or a method the realm no longer accepts) cannot say which limit:
 * `session_expired`. An unknown or deleted session (`identity_invalid_or_missing_credentials`: signed
 * out, ended from another device, past its last day) has no reason.
 */
export const IDENTITY_CODE_REASONS: Readonly<Record<string, string>> = {
  identity_session_ended: "session_expired",
  /** The code of a step-up was wrong (the API does not say how many attempts are left: 5 in 15 minutes). */
  identity_step_up_bad_code: "wrong_code",
  /** No authenticator app is set up for the account, so a code cannot be asked for. */
  identity_step_up_no_factor: "no_second_factor",
  /** An official who is not an administrator asked for an administrator's page. */
  identity_authority_admin_only: "admin_only",
};

const REASON_OF_PLATFORM_CODE: Readonly<Record<string, string>> = Object.fromEntries(
  [...Object.entries(PLATFORM_REASON_CODES), ...Object.entries(SIGN_IN_SESSION_REASON_CODES)].map(
    ([reason, code]) => [code, reason],
  ),
);

/**
 * The reason a stable code stands for, for a screen to switch on: `oversight_<reason>` is its
 * reason, a platform code of the table above is its reason, and any other code (the platform's own
 * `sign_in_required`, a code newer than this build) is none: the caller keeps the code and the
 * server's message.
 */
export function reasonOfCode(code: string): string | undefined {
  // A family's proposed default (`oversight_not_found`) says "no reason", though it has the prefix.
  if (PROPOSED_DEFAULT_CODES.has(code)) return undefined;
  if (code.startsWith(OVERSIGHT_CODE_PREFIX) && code.length > OVERSIGHT_CODE_PREFIX.length)
    return code.slice(OVERSIGHT_CODE_PREFIX.length);
  return REASON_OF_PLATFORM_CODE[code] ?? IDENTITY_CODE_REASONS[code];
}

/**
 * The code an answer carries when it has no reason, one per family, so every 4xx names a code of
 * the catalogue (`services/platform/service-kit/__tests__/error-codes-coverage.test.ts`). Where the platform has a code for
 * the situation it is used; the other three are Oversight's own (`oversight_*`).
 */
export const FAMILY_DEFAULT_CODES: Readonly<Record<ApiErrorCode, string | null>> = {
  unauthenticated: "sign_in_required",
  permission_denied: "missing_permission",
  not_found: "oversight_not_found",
  invalid_argument: "invalid_input",
  failed_precondition: "oversight_precondition_failed",
  aborted: "oversight_conflict",
  resource_exhausted: "rate_limited",
  // A 5xx is not a refusal: it carries no code.
  unavailable: null,
};

/** The proposed family defaults: they have the prefix of a reason's code and none is a reason. */
const PROPOSED_DEFAULT_CODES: ReadonlySet<string> = new Set(
  Object.values(FAMILY_DEFAULT_CODES).filter(
    (code): code is string => code !== null && code.startsWith(OVERSIGHT_CODE_PREFIX),
  ),
);

/** The family defaults that are Oversight's own (`oversight_*`), registered in `OVERSIGHT_ERROR_CODES`. */
export const OVERSIGHT_FAMILY_PROPOSED_CODES: readonly string[] = Object.values(
  FAMILY_DEFAULT_CODES,
)
  .filter((code): code is string => code !== null && code.startsWith(OVERSIGHT_CODE_PREFIX))
  .sort();
