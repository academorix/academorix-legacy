# verification

Provider-neutral identity verification (backlog 17.4; ADR 0012; plan
`docs/plans/identity-verification-kyc-kyb.md`): individual KYC and academy KYB behind
`IndividualVerificationProvider` / `BusinessVerificationProvider` (`domain.ts`). Didit is the first
adapter (`providers/didit.ts`, API v3, checked against docs.didit.me on 2026-10-16).

| Endpoint | |
| --- | --- |
| `POST /verification/cases` | open (or reuse) a case for a purpose under the current policy version |
| `GET /verification/cases` | my cases (an owner also sees the business case; `all=true` for owner / admin) |
| `GET /verification/cases/:id` | status, safe reasons, next step; facts for the subject; key people for owner / admin |
| `POST /verification/cases/:id/consent` | record the notice accepted (required before a session) |
| `POST /verification/cases/:id/consent/withdraw` | withdraw: cancels an open case, provider evidence erased |
| `POST /verification/cases/:id/sessions` | start / resume / retry a provider session; returns the hosted-flow URL |
| `POST /verification/cases/:id/cancel` | stop an open case |
| `POST /verification/cases/:id/deletion-request` | delete the provider-held evidence now |
| `POST /verification/webhooks/didit` | PUBLIC, HMAC over the whole body (`X-Signature` / `X-Signature-V2`), 300 s window |
| `POST /internal/verification/summary` | internal: the summary a domain service reads (17.6) |

Purposes: `staff_onboarding` (staff roles), `guardian_step_up` (guardians), `tenant_admin`
(owner / admin), `business_payouts` (the academy's legal entity; owners only). Policies are
append-only versions in `policy.ts`, hashes pinned in `domain.test.ts`.

**KYB.** One business session per case. Key people come from the provider's decision
(`verification_parties`, no names); each person the workflow asks to verify gets a linked-person case
(`parent_case_id`) routed by the provider's child session id. The parent is `verified` only when the
provider approved, the entity came from an official registry and is active, ownership data is complete
and every required person passed (`aggregateBusiness`); a missing owner is a coverage gap → review.
A verified business grants nobody an admin right.

**Jobs** (`jobs.ts`): outbox relay (1 min), reconciliation of quiet sessions (15 min), evidence deletion
at the provider (hourly, audited tombstone), expiry (daily), record purge (daily, only once counsel sets
`recordRetentionDays`).

**Events:** `verification-changed` v1 and `audit.recorded`, both staged in `verification_outbox` in the
same transaction as the change.

Owner (human steps): set `DiditApiKey`, `DiditWebhookSecret`, `DiditKycWorkflowId`, `DiditKybWorkflowId`
per environment; in the Didit Business Console create the KYC workflow (document + liveness + face match,
AML off) and the KYB workflow (registry + key people, AML off), set Didit data retention to the shortest
period, and add a webhook destination `https://api.academorix.com/verification/webhooks/didit`
(`webhook_version: v3`, events `status.updated`, `data.updated`); the destination's `secret_shared_key`
is `DiditWebhookSecret`.
