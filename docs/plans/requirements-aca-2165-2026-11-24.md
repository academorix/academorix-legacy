# ACA-2165: self-service requirements (build plan, 24 Nov 2026)

Spec (Linear copy by the HoE): the Requirements page, the Ops review queue, in-app agreements, the go-live
gate, the Verified badge, coach verification, the set-up guide, per type (academy, single coach, school).
Risk HIGH (legal acceptance records, identity documents). Owner: "all in day 1". Didit stays OFF; until its
safety checks pass and the owner says yes, a person decides every reviewed item (Ops queue).

## Shared rules (done, pure): `packages/academorix/domain/src/requirements.ts`

Keys, kinds (`requirementsKindOf(businessType)`), `requirementSpecs/Rows`, statuses, decisions, `goLiveGate`,
`isVerified`, `submissionProblem`, `LEGAL_DOCUMENTS` (kind, version, locale, SHA-256 of the approved source file).
Nobody recomputes the gate on the client: the server answers, the console renders.

Decisions taken (recommendations, recorded in the ticket):

- Gate = verification items (`trade_licence`, `owner_identity`, `coach_identity`, `signatory_authority`, as the kind needs)
  + agreements (`terms`, `dpa`, `privacy_notice`, `founding_agreement` only while a founding offer applies)
  + the safeguarding lead. Payout details, the SMS sender name and staff background checks are on the page but never block.
- Ops review roster capability: reuse `verification_review` (identity review already uses it). No new capability.
- The founding agreement (the order form, v1.5 held under ACA-2118) is not in the repository: its version, hash and
  link are platform settings `legal.foundingAgreement.version|sha256|path`; with none set it answers
  `requirements_agreement_unavailable` (the owner sets them when the signed-off text is published).
- `rejected` and `changes_requested` both let the academy submit again; the reason is shown to the academy.
- Single coach and school kinds follow the rules file; the tenant's `business_type` string is mapped by
  `requirementsKindOf` (the keys `school` / `single_coach` arrive with ACA-2166; today every tenant is an academy).

## Backend: `services/platform/tenancy` (new migration 49, RLS ENABLE + FORCE on every table)

Tables (tenant-owned, `withTenant`; reviewer reads go through a bypass clause the way `verification/review.ts` does):

- `agreement_acceptances` append-only (trigger refuses update/delete): id, tenant_id, kind, version, locale, document_sha256,
  signer_user_id, signer_name (typed, as the signer wrote it), signer_role, accepted_at, order_form boolean, ip_hash/ua_hash
  NOT stored (not needed). Unique (tenant_id, kind, version) so a second accept is a replay, not a second row.
- `requirement_items` one row per (tenant_id, key) for review items: status, file_ids text[] (platform/files ids only),
  number_last4 (identity items, last four only), text (SMS sender name / signatory name), submitted_by, submitted_at,
  decided_by, decided_at, decision_reason, attempt int. Never an image, a full number or a document's contents.
- `requirement_reviews` append-only trail: item id, attempt, action (submitted | approve | ask_again | reject), actor user id,
  reason, at.
- `tenants.verified_at timestamptz null` (global column on the tenant row, set/cleared in the decision transaction).

Endpoints (all `expose: true, auth: true`, `guard`, idempotency key on writes, `recordAudit`: who, what, when, ids and
status words only, never a file name or content):

- `GET /tenancy/requirements` `settings.tenant.view` → `RequirementsWire` {kind, verified, verifiedAt, gate (goLiveGate),
  items[] each {key, source, gates, status, reason (the reviewer's, for asked-again/rejected), submittedAt, decidedAt,
  file {id, name?} no, only fileCount, maskedNumber, text, detail (derived facts: counts)}, agreements[] {kind, version, locale
  list of available locales, current acceptance {version, signerName, acceptedAt, documentSha256} | null, document {path, sha256}},
  coaches[] {staffId, name, verified, reason}}.
- `POST /tenancy/agreements/accept` `settings.tenant.edit` (owner/admin): {idempotencyKey, kind, version, locale, documentSha256,
  signerName}. The server looks up the document (`legalDocument`, or the founding-agreement settings), refuses a version that is not
  current or a hash that does not match what the client displayed (`requirements_document_changed`), records the acceptance with the
  signer, time and hash; the founding agreement is recorded `order_form: true`. Audit `agreement.accepted` (kind, version, sha only).
- `POST /tenancy/requirements/:key/submit` `settings.tenant.edit`: {idempotencyKey, fileIds?, numberLast4?, text?} for a review key;
  `submissionProblem` first; the files must be the caller's own clean `requirement_document` uploads (files service purpose, below);
  moves the item to `in_review` (resets a previous decision), writes a trail row. Audit `requirement.submitted`.
- `GET /tenancy/requirements/:key/documents/:fileId` `settings.tenant.view`: signed GET URL of a submitted document (private slot,
  5 minutes), via `files.ownedFileUrl` purpose `requirement_document`, owner = the item id; academy owners/admins only.
- Operator side (Ops console), gated like identity review: Operator Flag + second factor + roster capability `verification_review`,
  else `not_found` (`services/platform/support` wrappers over tenancy `/internal/ops/tenancy/requirements/*`, per apps/operator/AGENTS.md rule 3):
  `GET /support/operator/requirements` (queue: items `in_review` across academies, oldest first, filters status/key/search;
  row = academy id + name, kind, key, attempt, submittedAt), `GET /support/operator/requirements/:itemId` (detail: academy, the
  item, masked number, text, trail, signed document URLs for the reviewer), `POST /support/operator/requirements/:itemId/decision`
  {idempotencyKey, decision approve|ask_again|reject, reason (required unless approve)}: only an `in_review` item
  (`canDecide`); writes the trail row, sets the status, recomputes `verified_at` (set when `isVerified`, cleared otherwise),
  publishes the academy notification (owner/admin, in-app + email: "Your <item> was approved / needs changes: <reason>" through
  the notifications topic the tenancy account notices already use), audit `requirement.decided` (decision, reason code, ids; the
  free-text reason is stored in the trail, shown to the academy, never in the audit).
- Readiness (`readiness.ts` / `readiness-rules.ts`): new required steps `agreements`, `verification`, `safeguardingLead`, all
  fed by `goLiveGate` (the same function), each with link `/settings/requirements#<key>`; `goLiveBlocker` names the first missing
  group; `POST /tenancy/go-live` already refuses while a required step is not done. Existing steps stay.
- Derived facts: payouts from `commerce.connectStatus()` (already gathered); safeguarding lead = safety's rota has at least one
  lead (new internal safety endpoint `requirementFacts`: {leadCount, coaches[{staffId, name, backgroundCheck: valid|expired|missing}]}
  reading `staff_credentials` of kind background check; special-category-free: words and counts only); coach verification =
  `verified` per coach when their background check is valid AND the academy's identity review passed.
- Founding offer applies when the academy has an active founding offer (the plan's `offer`).
- Files service: add purpose `requirement_document` (private, scanned, owner = the item once attached, read by owners/admins
  `settings.tenant.view` of the same academy; tenancy signs reviewer URLs as the academy through `ownedFileUrl`).
- Erasure: add the tables to tenancy's academy erasure (`erasure*.ts`): documents deleted through files, rows deleted;
  acceptances are kept for the legal retention period of the contract (state the choice in AGENTS.md) with the signer's name
  replaced by `erased` on the signer's own account erasure.
- PII tables: add rows (root `AGENTS.md` and `services/platform/tenancy/AGENTS.md`); regenerate `docs/privacy/field-classes.json`
  (`node tools/scripts/field-classes.mjs`), `docs/api/actions.json`, `tests/e2e/api/inventory.json`, `docs/api/measures.json`.
- Error codes: add every new code to `packages/academorix/domain/src/error-codes-platform.ts` (`tenancy_requirements_*`).

## API package `packages/academorix/api`

Routes (`src/http/routes-*.ts`), generated hooks / query keys / fixtures / clients via the repo scripts, fixture data for the
three kinds, the `Readiness` step ids. Hook names the UIs use: `useRequirements`, `useAcceptAgreement`, `useSubmitRequirement`,
`useRequirementDocumentUrl`, and for the operator `useOperatorRequirementsQueue`, `useOperatorRequirement`,
`useDecideRequirement`.

## Console (`apps/console`)

1. Requirements page `/settings/requirements` (Settings nav entry; deep links `#<key>`): the list in `requirements.items` order with
   status chips (colour is never the only signal), the reviewer's reason on asked-again / rejected, one action per item (accept,
   upload + submit, edit, view submitted), agreements block, per-kind wording through `terminology()`; masked identity numbers.
2. Agreement acceptance dialog: shows the version, links the public document (`/legal/<kind>`), the document hash (short),
   asks for the signer's typed full name, records through `useAcceptAgreement`; the founding agreement is labelled "order form".
3. Go-live page (`setup/go-live-page.tsx`) and the readiness steps: render the three new steps with state, reason and link; the
   Go live button stays disabled with the server's reason.
4. Verified academy badge (header / settings profile / go-live) when `verified`; coach verification chip in the staff list and on the
   Requirements page coach block.
5. Set-up guide: the guide step for requirements (`guide-anchors.ts`, set-up banner and onboarding checklist link to the page).
6. Every string through `@academorix/i18n` (en, ar, ru keys together), UI per `docs/standards/ui.md`, light and dark, accessible
   labels, no new pattern without adding it to the standard.

## Operator (`apps/operator`)

Ops review queue screen (nav entry gated by `verification_review`, `src/lib/nav.ts`): the queue with filters, the detail with the
signed documents (opened in a new tab through the signed URL), the masked number, the trail, the three decisions (approve, ask
again, reject) with a required reason, step-up already enforced server-side. Strings in `ops.*` (en, ar, ru).

## Tests (written with the code; run once at the end)

Pure: rules (done), the readiness gate, submission checks. Encore: acceptance records (version, signer, time, hash; replay;
changed hash refused; unavailable founding agreement), isolation between academies (RLS), the queue visible only to the
reviewer capability (`not_found` otherwise), decision transitions and `verified_at`, go-live refused until the gate opens and
allowed after, per-kind lists, documents readable only by the academy's owners and the reviewer, no document content or reason
text in the audit, erasure. UIs: component tests for the page, the dialog, the queue and the badge; an e2e spec only if the lane
runs it.
