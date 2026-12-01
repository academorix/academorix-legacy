# verification

KYC orchestration (backlog 17.4, first slice). Didit is the first provider behind
`IndividualVerificationProvider` (`domain.ts`).

| Endpoint | |
| --- | --- |
| `POST /verification/cases` | open (or reuse) my case for a purpose, under the versioned policy |
| `GET /verification/cases/:id` | status and safe next step |
| `POST /verification/cases/:id/consent` | record the notice accepted (required before a session) |
| `POST /verification/cases/:id/sessions` | start a provider session, returns the launch URL |
| `POST /verification/requests` | owner / admin asks a member to verify (staff onboarding, guardian step-up; 17.6) |
| `GET /verification/badges?userIds=` | verified yes / no + when, for members (display only, never grants access) |
| `GET /verification/mine` | my own checks in the active academy, newest first (what an admin asked, my part of the KYB; 17.6) |
| `GET /internal/verification/business-verified` | internal: is the caller's academy's business verification approved (commerce's Pay gate, 17.6); it reads the requirements register's row `business_verification`, which mirrors the newest KYB case (ACA-2586) |
| `/internal/verification/register*`, `/internal/ops/verification/register/*` | internal (ACA-2586): the one requirements register — the academy's rows, sending, signed document links, the Ops queue of ACA-2165, the move from tenancy and the counts (`register.ts`) |
| `POST /verification/cases/:id/appeal` | the subject asks for another look at a rejection (once, 30 days) |
| `POST /verification/business` | owner / admin opens (or reuses) the academy's KYB case; the caller is linked as authorized representative |
| `GET /verification/business` | owner / admin: the latest KYB case and its linked people with their check status |
| `POST /verification/business/parties` | owner / admin links a member (director, officer, shareholder, UBO, representative); required roles get their own `business_payouts` KYC case |
| `POST /verification/webhooks/didit` | public, signed; moves the case forward, audited; a terminal result publishes `verification-case-decided` v1 |
| `GET /verification/review/queue` | reviewer: cases awaiting review, all academies, oldest first (17.5) |
| `GET /verification/review/cases/:id` | reviewer: case, attempts, decision history; the read is audited |
| `POST /verification/review/cases/:id/decision` | reviewer: approve / reject / request_resubmission / escalate / provider_issue + reason code; audited |

Jobs: `verification-evidence-retention` (daily) deletes provider-held evidence past `delete_after`
at the provider, then marks the reference and audits `verification_evidence.deleted`.

Reviewers (17.5) are platform operators with the roster capability `verification_review` (support's
`operator_roster`; `support` does not imply it) who signed in with a second factor. Everyone else gets
`not_found`. Decisions are append-only (`verification_reviews`).

Policy (ACA-704, ID-D18, the CTO's decision): `verification.*` settings (`settings-definitions.ts`,
pure rules in `policy.ts`, read per academy in `policy-read.ts`, cached 30 s, the decided defaults on
an outage):

| Key | Scope | Default |
| --- | --- | --- |
| `verification.countries.enabled` | platform (Ops) | `["AE"]`: UAE on; Saudi Arabia configured but off |
| `verification.idTypes.ae` / `.sa` | platform (Ops) | Emirates ID or passport plus visa / national ID or Iqama |
| `verification.kyc.subjects` | platform (Ops) | academy owner, payout beneficiaries, signatories |
| `verification.kyb.requiredBefore` | platform (Ops) | the first payout and a Connect paid plan (`businessVerified.requiredBefore`) |
| `verification.kyc.childContactStaff` | academy | off: staff who work with children are checked only where the academy turns it on |

Minors are never checked (not a setting), and no raw ID number, image or provider payload is kept
(ADR 0012). `POLICY_VERSION` is `2026-11-v2`.

KYB: a business case (`subject_kind = organization`) is verified only when Didit verifies the entity
AND every required person (`kybRequiredRoles(policy)`: the representative while signatories are a
KYC subject, UBOs while payout beneficiaries are) verified their own case
(`aggregateKyb`); until then it waits as `in_progress` / `linked_persons_pending`, and a failed
person sends it to review. Re-aggregation runs on each linked person's webhook and reviewer decision.

Pay gate (17.6): with the global capability flag `pay.requireBusinessVerification` on (default: staging
only), `POST /commerce/admin/connect/onboarding` refuses to create a NEW connected account until
`business-verified` answers yes; an account started earlier keeps onboarding. Console: Settings →
Payments → Business verification (owner / admin: start / continue, the required people and their
status, "Verify my identity" for the caller's own part) and Sign-in & security → Identity checks (the
checks asked of me: consent to the notice shown, then the provider's page).

Owners / admins add academy members to the business check in a role (Settings → Payments); someone
outside the academy is invited as a member first, then verifies after signing in. The person's own
checks (console Sign-in & security, mobile Settings → Identity checks) offer consent + start, "Try
again" after a resubmission request, and "Ask for a review" on a rejection (`appealCase`). Minors are
never verified: per the 17.1 policy (`minor_subject`) identity runs through the guardian
(`guardian_step_up`). Registry / document party sources (17.4): the signed KYB webhook's people (`decision.key_people`:
directors, officers, shareholders, UBOs, authorized representatives; parsed in `providers/didit.ts`, shape
to re-check against Didit's docs in 17.2) become `verification_parties` rows with `source` registry or
document, keeping only the role and an opaque keyed `person_ref` (never a name, DOB or share). A person
whose email matches an academy member (`identity.matchMembersByEmail`, address never stored) is linked to
that member (required roles get their own KYC case); anyone else stays unmatched (`subject_user_id` null)
and keeps the business case waiting until an owner / admin links them (`POST
/verification/business/parties/:partyId/link`). `businessWire.missingRoles` lists required roles no member
holds. The live Didit KYB webhook check stays with the owner.
The reviewer screen is the ops console's **Identity review** module (`apps/academorix/ops`, `/verification`).
The retention period (`EVIDENCE_RETENTION_DAYS`, 30) is a default pending 17.1 / 17.2. The Didit webhook signature scheme and endpoints must be
re-checked against Didit's current docs before the first live call (17.2).

Owner: set `DiditApiKey`, `DiditWebhookSecret`, `DiditKycWorkflowId`, `DiditKybWorkflowId` per environment, and register
`https://api.academorix.com/verification/webhooks/didit` in the Didit console.

## Kill switch and launch gate (17.7)

Each provider has a global capability flag, `verification.provider.<key>` (catalogue:
`packages/academorix/api/src/core/flags.ts`). With it off, `POST /verification/cases/:id/sessions`
answers `failed_precondition` before any provider call; webhooks for sessions already started
still land. Defaults: on in development / staging, **off in production**. A Platform Operator
flips it without a deploy: `POST /internal/config/overrides` `{ layer: "global", key:
"verification.provider.didit", value: true | false }` (audited, history kept). A config outage
fails closed (no new session).

Turn it on in production only after every gate item is ticked:

- [ ] Live UAE test (KSA if in scope): pass, reject, resubmit and expired paths on real documents, in en / ar.
- [ ] Security review: webhook signature + replay window against Didit's current docs, tenant
      isolation (`isolation.test.ts` green), reviewer console (17.5) least privilege + MFA.
- [ ] Deletion drill: a case's evidence reference reaches its deadline and the provider copy is deleted.
- [ ] Incident drill: flip the kill switch off in staging, confirm new sessions stop and in-flight results still land, flip it back.
- [ ] Cost: per-check price and monthly volume agreed; Didit console spend alert set. The ops console's
      Identity review page shows provider sessions per month × provider × KYC / KYB
      (`GET /verification/review/usage`, reviewers only) to compare against the rate card.

## Generated files

`service.declaration.ts` declares the service (name, middlewares, database, idempotency, audit, erasure, the evidence
retention cron, the four generated endpoints). `pnpm academorix gen service platform/verification` turns it into
`encore.service.ts`, `db.ts`, `orm.ts`, `cache.ts`, `audit-publish.ts`, `erasure.ts`, `cron.ts` and `api.ts`; add
`--check` to verify them (exit 1 if one is stale, missing or edited by hand). These eight files are generated: edit
the declaration, never them. The handlers of `myCases`, `getCase`, `recordConsent` and `appealCase` are in `cases.ts`,
the wire types in `wire.ts`; every other endpoint is written by hand (`open.ts`, `badges.ts`, `session.ts`, `kyb.ts`,
`review.ts`, `webhook.ts`, `retention.ts`).
