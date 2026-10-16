# 0016 — Identity verification (KYC + KYB): `services/platform/verification`

- Status: Accepted for the backend MVP; launch gated on owner decisions 17.1 and vendor diligence 17.2
- Date: 2026-10-16
- Deciders: the owner (request 2026-10-15); Claude (design)
- Row: `REMAINING-TASKS.md` 17.4 (builds on the plan `docs/plans/identity-verification-kyc-kyb.md` and the contract in ADR 0014)

## Context

UAE PASS covers verified identity at sign-in for UAE residents. Document + selfie KYC for everyone else,
and KYB of an academy before Academorix Pay, need a vendor. The plan picks Didit (KYC + KYB, one API) for
the proof of concept. The platform must not be tied to it, must hold no raw IDs or selfies, and must never
ask a child for biometrics.

## Decision

1. **Placement.** One Encore service `services/platform/verification` with its own database
   (product-agnostic). It owns cases, attempts, evidence references, consents, key people, policy
   versions, normalized outcomes, audit and retention. Domain services read a summary
   (`/internal/verification/summary`) or the `verification-changed` v1 event and decide what a result
   permits; **a result is never a permission** (a verified business grants no admin right).
2. **Provider-neutral adapters.** `IndividualVerificationProvider` and `BusinessVerificationProvider`
   (`domain.ts`). An adapter returns our statuses (13), reason codes and minimized facts only; provider
   names stop in `providers/<name>.ts`. The registry resolves an attempt's adapter by its stored key.
3. **Didit specifics** (docs checked 2026-10-16): `POST /v3/session/` (the workflow selects KYC or KYB),
   `GET /v3/session/{id}/decision/`, `DELETE /v3/session/{id}/delete/` (`privacy_erasure` on a subject's
   request; deleting a KYB parent deletes the key people's child sessions). Webhooks are accepted only with
   `X-Signature` (raw body) or `X-Signature-V2` (canonical JSON) — both cover the decision. The deprecated
   `X-Signature-Simple` signs four envelope fields only and is **refused**.
4. **Routing, idempotency, ordering.** A global `verification_session_routes` table maps a provider session
   to tenant / case / attempt (the provider calls before a tenant is known, and child KYC sessions carry no
   correlation of ours). The ledger dedupes on the provider's `event_id`; an update older than the newest
   applied one is ignored; an unroutable session answers 404 so the provider retries; a 15-minute
   reconciliation job fetches decisions for quiet sessions (Didit drops a delivery after two retries).
5. **Transitions.** Any in-flight status may reach a decision directly; a provider reversing its own
   decision goes to `needs_review`, never a silent flip. An under-18 result is never auto-verified.
6. **KYB aggregation.** The parent is verified only when the provider approved, the entity came from an
   official registry and is active, ownership data is complete and every required key person passed their
   own linked-person case. A missing owner / officer is a coverage gap → review, never a pass. People still
   verifying keep the parent `awaiting_user`.
7. **Policies** are append-only versions in code with pinned hashes; a case stores version + hash. AML off.
   Open values are explicit: no country restriction, no time-based validity, no record-retention period
   until counsel sets one; provider evidence is deleted at the provider 30 days after the decision.
8. **Outbox.** Audit and domain events are staged in the same transaction as the change and relayed by a
   1-minute cron.

## Consequences

- Reviewer decisions and the operator queue are 17.5; product workflows and badges are 17.6; the pilot,
  kill switch per provider and cost dashboard are 17.7.
- Adding a vendor is one adapter + a registry entry; no schema change.
- Secrets `DiditApiKey`, `DiditWebhookSecret`, `DiditKycWorkflowId`, `DiditKybWorkflowId` are set by the owner.
