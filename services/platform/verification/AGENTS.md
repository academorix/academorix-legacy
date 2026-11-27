# verification — agent guide

Provider-neutral identity verification (backlog 17; plan `docs/plans/identity-verification-kyc-kyb.md`).
Product-agnostic: it returns a result, the domain service decides what it permits.

- Tenant, subject and academy root come from `AuthData` only. Case tables: `withTenant` + RLS ENABLE + FORCE.
- Provider status names never leave `providers/<name>.ts`; the domain speaks `domain.ts` statuses and reasons.
- Webhooks: signature over the raw body + replay window, ledger keyed by provider event, forward-only status.
- Kill switch: new sessions only start while `verification.provider.<key>` is on (`activeKycProvider()`); webhooks use `kycProvider()` so in-flight results still land.
- Secrets: `DiditApiKey`, `DiditWebhookSecret`, `DiditKycWorkflowId`, `DiditKybWorkflowId` (`secrets.ts`); values set by a human.
- Retention: `retention.ts` (cron in the generated `cron.ts`) is the only cross-academy read (bypass clause); provider delete first, then mark.
- Events: `verification-case-decided` v1 (`events.ts`) on terminal results — ids, status, reason code only.
- Review console (17.5, `review.ts`): Operator Flag + second factor + roster capability `verification_review`, else `not_found`. `withPrivileged` (bypass clause) only for the reviewer queue and case reads; decisions write through `withTenant` in the case's academy.
- KYB (`kyb.ts`): owner / admin only; the business case has no subject user. Its status is `aggregateKyb` over the entity result and the required people's own cases — never set it directly.
- Never store a document image, selfie, biometric or full provider response; never log them.

## Generated files

- The service is declared in `service.declaration.ts` (literals only; the generator reads it, never runs it).
  `node tools/scripts/gen-service.mjs platform/verification` writes `encore.service.ts`, `db.ts`, `orm.ts`, `cache.ts`,
  `audit-publish.ts` (both recorders), `erasure.ts`, `cron.ts` (the evidence-retention cron, which replaces `jobs.ts`)
  and `api.ts`; `--check` exits 1 when one is stale, missing or edited by hand.
  **Never edit those eight files**: change the declaration and run the command.
- Generated endpoints: `myCases`, `getCase`, `recordConsent` and `appealCase`; their handlers are plain functions in
  `cases.ts` (with what the case endpoints share: `wire`, `loadCase`, `actsFor`, `seesAll`), their wire types in `wire.ts`.
  The service has no permission key anywhere (who may do what is a role, row or roster rule), so every generated
  endpoint is `member` and the rule stays in the handler. The order in the generated wrappers is fixed: session, input
  checks (`recordConsent` only: notice version, then locale), key and replay, one transaction (the case id check and
  the row rule are read there, as today: `getCase` has no `prepare`), audit after the commit (`appealCase` only).
- `recordConsent` records no audit line and must not get one (`audit: null` in the declaration; `order.test.ts` pins it).
- Written by hand and listed under `handWritten`, each for its reason: `openCase` and `requestCheck` (`open.ts`: checks
  that need the caller before the replay, a cross-service call in `requestCheck`, the shared two-transaction
  `openOrReuse`), `badges` (`badges.ts`: an empty answer and an identity call before the transaction),
  `createSession` (`session.ts`: two transactions around the kill switch and the provider call), the KYB endpoints
  (`kyb.ts`), the reviewer console (`review.ts`: operator caller, cross-academy reads), the public webhook
  (`webhook.ts`: raw), the internal cron endpoint (`retention.ts`) and the website's Verified marks read
  (`site-marks.ts`). `secrets.ts` and `providers/` are never generated.
- Website "Verified" marks (`site-marks.ts`, SITE-T34, CTO decision 26 Nov): a mark only when the deciding case
  stands verified NOW (not expired, not revoked: no newer non-verified decision, consent not withdrawn, every required
  KYB person still standing); any doubt is no mark. The answer is a yes / no per academy and per staff ref plus the
  business check's day, never a reason, document, provider or user id. Guardian step-up never marks anyone.

## PII

| Data | Where | Notes |
| --- | --- | --- |
| Case (subject user id, purpose, claimed country, status, safe reason) | `verification_cases` | subject and owner / admin only; no name, DOB or document number |
| Provider session id, attempt result | `verification_attempts` | ids and normalized result only |
| Evidence reference + deletion deadline | `verification_evidence` | a pointer to provider-held evidence, never the evidence |
| Consent (who, notice version, locale, time) | `verification_consents` | append-only; withdrawal sets `withdrawn_at` |
| Reviewer decisions + subject appeals (actor, action, reason code, notes, status before / after) | `verification_reviews` | append-only; reviewers only (notes never reach the subject or the audit log; restricted codes such as `suspected_fraud` reach the subject as no reason) |
| KYB parties (business case, member user id or null, role, required, linked case, source, opaque `person_ref` for provider-named people) | `verification_parties` | owner / admin only; no name, DOB or ownership share; `person_ref` is a keyed hash, not reversible to a name; the matching email is used transiently and never stored |
| Webhook ledger (provider event key) | `verification_webhook_events` | global, no personal data |
