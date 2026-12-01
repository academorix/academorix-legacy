# Oversight error codes: the platform catalogue

Status: REGISTERED (ACA-842, 26 Nov 2026). The 217 codes below (214 from reasons and the three family defaults) are
`OVERSIGHT_ERROR_CODES` in `packages/academorix/domain/src/core/errors/error-codes-oversight.error.ts`, spread into `ERROR_CODES`. The
source is `packages/oversight/api/src/core/reason-codes.ts` (`OVERSIGHT_REASON_CODES`);
`core.reason-codes.test.ts` fails when this file, that table and the catalogue disagree.

## Why

An Oversight refusal now travels in the platform's own wire shape (Encore's error JSON, spec section 7.2):

```json
{ "code": "invalid_argument", "message": "The grounds name a person.",
  "details": { "fields": [ { "field": "grounds", "message": "Remove the name." },
                           { "field": "code", "message": "oversight_person_in_text" } ],
               "requestId": "7f0e..." } }
```

The stable code rides in `details.fields[{ field: "code" }]` (`ERROR_CODE_FIELD`, `services/platform/service-kit/errors.ts`
`withCode`), as `coded.*` writes it. `services/platform/service-kit/__tests__/error-codes-coverage.test.ts` fails a 4xx whose code is not in
`ERROR_CODES`, so every code below must be registered before `services/oversight` throws it. The Oversight
screens still switch on a `reason` word (`same_approver`); the client turns the code back into that word
(`reasonOfCode`), so neither side needs a second vocabulary.

Naming: a code is snake_case with an underscore (`ERROR_CODE_SHAPE`), so the form is
`oversight_<reason>`, not `oversight.<reason>` (a dot is not a valid code), and carries the service's name as every
other service's codes do.

## Where they go

1. The file `packages/academorix/domain/src/core/errors/error-codes-oversight.error.ts` exporting `OVERSIGHT_ERROR_CODES` (every code of the
   two tables below, sorted), spread into `ERROR_CODES` in `error-codes.ts` beside the other service lists.
2. `services/oversight` throws them with `coded.*(code, message)` (the family is the Encore code of the `coded` helper:
   `failedPrecondition`, `permissionDenied`, ...). Statuses are Encore's: `failed_precondition` is 400, `aborted` 409 (a
   stale revision), never 412.
3. The copy: `error.code.<code>` in the i18n catalogue is optional for Oversight (its screens read their own
   `oversight.*` keys by reason), required if another client shows the code.

## Reasons that are a platform code already

| Reason | Platform code |
| --- | --- |
| `reauth_required` | `step_up_required` |
| `sso_reauth_required` | `sso_reauth_required` |
| `second_factor_required` | `realm_second_factor_required` |
| `principal_not_allowed` | `principal_not_allowed` |
| `authority_principal_required` | `authority_principal_required` |

The last three are the sign-in session's own codes (branch `claude/signin-realms-48f164`, `services/platform/service-kit/principal-guard.ts` and
`authz.ts`; `ERROR_CODE_FIELD` is the platform's constant, `"code"`): `realm_second_factor_required` is a
`failed_precondition` (the authority requires a second factor and the session has none yet: only personal endpoints
answer until a step-up), and the other two are non-leaking `not_found`s (an authority session on a non-authority endpoint;
a non-official on an Oversight endpoint). They are in the catalogue (`error-codes-platform.ts`).

`reauth_required` moves from `failed_precondition` to the platform's `permission_denied` (`services/platform/service-kit/step-up.ts`
`requireFreshSecondFactor`, the same ten-minute window as spec 7.8.5).

`sso_reauth_required` (`permission_denied`, details `purpose` and `provider`) is a record that names a person while the
authority connected its single sign-on and the session has not confirmed through it in the last ten minutes
(`services/platform/service-kit/step-up.ts` `requireFreshSsoStepUp`; board AuthRealmStates F). `beginSsoStepUp` starts the confirmation.
The server throws the reason word itself as the code (ACA-2630, 30 Nov 2026): one word from the server to the screen.
The platform's earlier, second name for it is retired; no endpoint threw it (`services/oversight` has no named-record
route yet, ACA-2880).

## A code for a refusal with no reason

| Family | Status | Code | |
| --- | --- | --- | --- |
| `unauthenticated` | 401 | `sign_in_required` | exists |
| `permission_denied` | 403 | `missing_permission` | exists |
| `not_found` | 404 | `oversight_not_found` | registered |
| `invalid_argument` | 400 | `invalid_input` | exists |
| `failed_precondition` | 400 | `oversight_precondition_failed` | registered |
| `aborted` | 409 | `oversight_conflict` | registered |
| `resource_exhausted` | 429 | `rate_limited` | exists |
| `unavailable` | 503 | none (a 5xx is not a refusal) | exists |

## Oversight codes (214 from reasons)

One per reason; the family is the one the fixture answers with, a code listed under two families is thrown under either.

| Code | Family | Status |
| --- | --- | --- |
| `oversight_academy_exists` | `failed_precondition` | 400 |
| `oversight_agent_busy` | `failed_precondition` | 400 |
| `oversight_agent_unavailable` | `failed_precondition` | 400 |
| `oversight_already_accepted` | `failed_precondition` | 400 |
| `oversight_already_added` | `failed_precondition` | 400 |
| `oversight_already_answered` | `failed_precondition` | 400 |
| `oversight_already_applied` | `failed_precondition` | 400 |
| `oversight_already_asked` | `failed_precondition` | 400 |
| `oversight_already_confirmed` | `failed_precondition` | 400 |
| `oversight_already_connected` | `failed_precondition` | 400 |
| `oversight_already_contacted` | `failed_precondition` | 400 |
| `oversight_already_decided` | `failed_precondition` | 400 |
| `oversight_already_discarded` | `failed_precondition` | 400 |
| `oversight_already_dismissed` | `failed_precondition` | 400 |
| `oversight_already_done` | `failed_precondition` | 400 |
| `oversight_already_ended` | `failed_precondition` | 400 |
| `oversight_already_governed` | `failed_precondition` | 400 |
| `oversight_already_invited` | `failed_precondition` | 400 |
| `oversight_already_linked` | `failed_precondition` | 400 |
| `oversight_already_on_map` | `failed_precondition` | 400 |
| `oversight_already_paused` | `failed_precondition` | 400 |
| `oversight_already_recorded` | `failed_precondition` | 400 |
| `oversight_already_reminded` | `failed_precondition` | 400 |
| `oversight_already_replied` | `failed_precondition` | 400 |
| `oversight_already_requested` | `failed_precondition` | 400 |
| `oversight_already_running` | `failed_precondition` | 400 |
| `oversight_already_scheduled` | `failed_precondition` | 400 |
| `oversight_already_started` | `failed_precondition` | 400 |
| `oversight_already_testing` | `failed_precondition` | 400 |
| `oversight_already_waiting` | `failed_precondition` | 400 |
| `oversight_appeal_exists` | `failed_precondition` | 400 |
| `oversight_approval_closed` | `failed_precondition` | 400 |
| `oversight_approval_expired` | `failed_precondition` | 400 |
| `oversight_approval_pending` | `failed_precondition` | 400 |
| `oversight_approver_not_allowed` | `failed_precondition` | 400 |
| `oversight_approver_required` | `failed_precondition` | 400 |
| `oversight_assertion_invalid` | `permission_denied` | 403 |
| `oversight_assignee_out_of_reach` | `failed_precondition` | 400 |
| `oversight_assistant_off` | `failed_precondition` | 400 |
| `oversight_assistant_rate_limit` | `resource_exhausted` | 429 |
| `oversight_audience_fixed` | `failed_precondition` | 400 |
| `oversight_bad_header` | `invalid_argument` | 400 |
| `oversight_bad_range` | `invalid_argument` | 400 |
| `oversight_bad_response` | `unavailable` | 503 |
| `oversight_bad_signature` | `permission_denied` | 403 |
| `oversight_beta_code_required` | `permission_denied` | 403 |
| `oversight_call_not_open` | `failed_precondition` | 400 |
| `oversight_call_not_ringing` | `failed_precondition` | 400 |
| `oversight_cancelled` | `failed_precondition` | 400 |
| `oversight_case_closed` | `failed_precondition` | 400 |
| `oversight_case_exists` | `failed_precondition` | 400 |
| `oversight_challenge_expired` | `failed_precondition` | 400 |
| `oversight_challenge_used` | `failed_precondition` | 400 |
| `oversight_checksum_mismatch` | `failed_precondition` | 400 |
| `oversight_code_attempts` | `failed_precondition` | 400 |
| `oversight_code_invalid` | `permission_denied` | 403 |
| `oversight_code_not_confirmed` | `failed_precondition` | 400 |
| `oversight_conflict_of_interest` | `failed_precondition` | 400 |
| `oversight_csrf` | `permission_denied` | 403 |
| `oversight_detail_not_accepted` | `invalid_argument` | 400 |
| `oversight_device_not_bound` | `failed_precondition` | 400 |
| `oversight_document_removed` | `failed_precondition` | 400 |
| `oversight_domain_taken` | `failed_precondition` | 400 |
| `oversight_duplicate_rows` | `invalid_argument` | 400 |
| `oversight_ended` | `failed_precondition` | 400 |
| `oversight_evidence_missing` | `failed_precondition` | 400 |
| `oversight_evidence_required` | `failed_precondition` | 400 |
| `oversight_expired` | `failed_precondition`, `permission_denied` | 400, 403 |
| `oversight_failed` | `failed_precondition` | 400 |
| `oversight_file_failed` | `failed_precondition` | 400 |
| `oversight_file_in_use` | `failed_precondition` | 400 |
| `oversight_file_rejected` | `failed_precondition` | 400 |
| `oversight_file_type` | `invalid_argument` | 400 |
| `oversight_finding_missing` | `failed_precondition` | 400 |
| `oversight_hard_bounce` | `failed_precondition` | 400 |
| `oversight_idempotency_key_reused` | `failed_precondition` | 400 |
| `oversight_inspector_busy` | `failed_precondition` | 400 |
| `oversight_inspector_known` | `failed_precondition` | 400 |
| `oversight_inspector_on_leave` | `failed_precondition` | 400 |
| `oversight_integrity_missing` | `failed_precondition` | 400 |
| `oversight_invalid_filter` | `invalid_argument` | 400 |
| `oversight_invitation_not_accepted` | `failed_precondition` | 400 |
| `oversight_invitation_open` | `failed_precondition` | 400 |
| `oversight_invitation_used` | `failed_precondition` | 400 |
| `oversight_items_unanswered` | `failed_precondition` | 400 |
| `oversight_key_not_active` | `failed_precondition` | 400 |
| `oversight_last_holder` | `failed_precondition` | 400 |
| `oversight_lead_already_named` | `failed_precondition` | 400 |
| `oversight_link_required` | `failed_precondition` | 400 |
| `oversight_module_already_in` | `invalid_argument` | 400 |
| `oversight_module_not_addable` | `invalid_argument` | 400 |
| `oversight_module_not_in_pack` | `invalid_argument` | 400 |
| `oversight_module_not_removable` | `invalid_argument` | 400 |
| `oversight_module_unknown` | `invalid_argument` | 400 |
| `oversight_names_not_accepted` | `failed_precondition` | 400 |
| `oversight_no_bytes` | `failed_precondition` | 400 |
| `oversight_no_draft` | `failed_precondition` | 400 |
| `oversight_no_lead` | `failed_precondition` | 400 |
| `oversight_no_licence_yet` | `failed_precondition` | 400 |
| `oversight_no_money_permission` | `permission_denied` | 403 |
| `oversight_no_object` | `not_found` | 404 |
| `oversight_no_pathway` | `failed_precondition` | 400 |
| `oversight_no_recipients` | `failed_precondition` | 400 |
| `oversight_no_route` | `not_found` | 404 |
| `oversight_no_threshold` | `failed_precondition` | 400 |
| `oversight_no_upload` | `not_found` | 404 |
| `oversight_not_an_approver` | `failed_precondition` | 400 |
| `oversight_not_an_invitation` | `failed_precondition` | 400 |
| `oversight_not_answered` | `failed_precondition` | 400 |
| `oversight_not_asked` | `failed_precondition`, `invalid_argument` | 400 |
| `oversight_not_awaiting_approval` | `failed_precondition` | 400 |
| `oversight_not_blocked` | `failed_precondition` | 400 |
| `oversight_not_clean` | `failed_precondition` | 400 |
| `oversight_not_closed` | `failed_precondition` | 400 |
| `oversight_not_confirmable` | `failed_precondition` | 400 |
| `oversight_not_connected` | `failed_precondition` | 400 |
| `oversight_not_directory` | `invalid_argument` | 400 |
| `oversight_not_expired` | `failed_precondition` | 400 |
| `oversight_not_failed` | `failed_precondition` | 400 |
| `oversight_not_in_progress` | `failed_precondition` | 400 |
| `oversight_not_late` | `failed_precondition` | 400 |
| `oversight_not_linked` | `failed_precondition` | 400 |
| `oversight_not_open` | `failed_precondition` | 400 |
| `oversight_not_paused` | `failed_precondition` | 400 |
| `oversight_not_ready` | `failed_precondition` | 400 |
| `oversight_not_refused` | `failed_precondition` | 400 |
| `oversight_not_requester` | `permission_denied` | 403 |
| `oversight_not_sent` | `failed_precondition` | 400 |
| `oversight_not_shared` | `failed_precondition` | 400 |
| `oversight_not_started` | `failed_precondition` | 400 |
| `oversight_not_submitted` | `failed_precondition` | 400 |
| `oversight_not_today` | `failed_precondition` | 400 |
| `oversight_not_waiting` | `failed_precondition` | 400 |
| `oversight_not_your_step` | `permission_denied` | 403 |
| `oversight_nothing_changed` | `invalid_argument` | 400 |
| `oversight_nothing_to_approve` | `failed_precondition` | 400 |
| `oversight_nothing_to_change` | `failed_precondition` | 400 |
| `oversight_nothing_to_confirm` | `failed_precondition` | 400 |
| `oversight_nothing_to_publish` | `failed_precondition` | 400 |
| `oversight_nothing_to_reuse` | `failed_precondition` | 400 |
| `oversight_nothing_waiting` | `failed_precondition` | 400 |
| `oversight_notice_too_short` | `invalid_argument` | 400 |
| `oversight_out_of_period` | `invalid_argument` | 400 |
| `oversight_own_account` | `failed_precondition` | 400 |
| `oversight_own_photo` | `permission_denied` | 403 |
| `oversight_own_request` | `failed_precondition` | 400 |
| `oversight_owner_not_allowed` | `failed_precondition` | 400 |
| `oversight_owner_only` | `permission_denied` | 403 |
| `oversight_pack_version_mismatch` | `failed_precondition` | 400 |
| `oversight_passkey_limit` | `failed_precondition` | 400 |
| `oversight_person_in_photo` | `invalid_argument` | 400 |
| `oversight_person_in_text` | `invalid_argument` | 400 |
| `oversight_photo_refused` | `failed_precondition`, `invalid_argument` | 400 |
| `oversight_place_not_confirmed` | `failed_precondition` | 400 |
| `oversight_presence_refused` | `failed_precondition` | 400 |
| `oversight_proof_picture_used` | `failed_precondition` | 400 |
| `oversight_projection_needed` | `failed_precondition` | 400 |
| `oversight_provider_down` | `failed_precondition` | 400 |
| `oversight_publication_pending` | `failed_precondition` | 400 |
| `oversight_quote_accepted` | `failed_precondition` | 400 |
| `oversight_read_only` | `permission_denied` | 403 |
| `oversight_reason_missing` | `failed_precondition` | 400 |
| `oversight_rebind_required` | `failed_precondition` | 400 |
| `oversight_record_not_found` | `failed_precondition` | 400 |
| `oversight_request_in_progress` | `failed_precondition` | 400 |
| `oversight_resend_too_soon` | `resource_exhausted` | 429 |
| `oversight_safety_unconfirmed` | `failed_precondition` | 400 |
| `oversight_same_approver` | `failed_precondition` | 400 |
| `oversight_scan_pending` | `failed_precondition` | 400 |
| `oversight_scan_timeout` | `unavailable` | 503 |
| `oversight_scope_not_allowed` | `failed_precondition` | 400 |
| `oversight_senior_approver_required` | `failed_precondition` | 400 |
| `oversight_session_expired` | `unauthenticated` | 401 |
| `oversight_session_idle` | `unauthenticated` | 401 |
| `oversight_session_revoked` | `unauthenticated` | 401 |
| `oversight_setup_finished` | `failed_precondition` | 400 |
| `oversight_severity_below_pack` | `invalid_argument` | 400 |
| `oversight_sign_in_rate_limit` | `resource_exhausted` | 429 |
| `oversight_simulated_proof_only` | `failed_precondition` | 400 |
| `oversight_size_mismatch` | `failed_precondition` | 400 |
| `oversight_stale_revision` | `aborted` | 409 |
| `oversight_state_expired` | `failed_precondition` | 400 |
| `oversight_statutory_rule` | `failed_precondition` | 400 |
| `oversight_step_not_allowed` | `failed_precondition` | 400 |
| `oversight_step_not_appealable` | `failed_precondition` | 400 |
| `oversight_still_reading` | `failed_precondition` | 400 |
| `oversight_suppression_violation` | `failed_precondition` | 400 |
| `oversight_text_not_accepted` | `invalid_argument` | 400 |
| `oversight_too_large` | `invalid_argument` | 400 |
| `oversight_too_long` | `failed_precondition` | 400 |
| `oversight_too_many_attempts` | `resource_exhausted` | 429 |
| `oversight_too_many_exports` | `resource_exhausted` | 429 |
| `oversight_too_many_in_a_row` | `failed_precondition` | 400 |
| `oversight_too_many_keys` | `failed_precondition` | 400 |
| `oversight_too_many_uploads` | `resource_exhausted` | 429 |
| `oversight_totals_mismatch` | `invalid_argument` | 400 |
| `oversight_unknown_column` | `invalid_argument` | 400 |
| `oversight_unknown_filter` | `invalid_argument` | 400 |
| `oversight_unknown_language` | `invalid_argument` | 400 |
| `oversight_unknown_purpose` | `invalid_argument` | 400 |
| `oversight_unknown_surface` | `invalid_argument` | 400 |
| `oversight_unsafe_content` | `invalid_argument` | 400 |
| `oversight_unsupported_format` | `invalid_argument` | 400 |
| `oversight_unsupported_type` | `invalid_argument` | 400 |
| `oversight_use_directory` | `failed_precondition` | 400 |
| `oversight_visit_closed` | `failed_precondition` | 400 |
| `oversight_visit_paused` | `failed_precondition` | 400 |
| `oversight_visit_reassigned` | `failed_precondition` | 400 |
| `oversight_waiting_for_information` | `failed_precondition` | 400 |
| `oversight_weights_sum` | `invalid_argument` | 400 |
| `oversight_window_closed` | `failed_precondition` | 400 |
| `oversight_wrong_kind` | `invalid_argument` | 400 |
| `oversight_wrong_purpose` | `invalid_argument` | 400 |
| `oversight_wrong_status` | `failed_precondition` | 400 |
