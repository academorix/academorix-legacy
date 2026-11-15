# website — agent notes

Ops > Website: what a visitor reads on academorix.com that is not page words (those stay in Sanity,
opened from Ops). Promotions, status chips, providers and the versioned price catalogue. Plan:
`.claude/worktrees/OPS-WEBSITE-CONTROL-PLAN.md`.

- Every table is GLOBAL by design (Academorix's own site, no tenant, no RLS), like `founding_offer_grants`
  and the support roster. Access is code-enforced: operator endpoints need the roster capability
  `website` to write (`authority.ts`); every operator may read (`canEdit` says whether they can write).
  The public endpoints (`public.ts`) have no sign-in and return only visitor-safe fields.
- Writes: capability `website`, an `Idempotency-Key`, a typed reason (10-500) where a visitor's view
  changes, and a fresh second factor (step-up) on approve, pause, resume, end, schedule, cancel, status
  and provider changes. Approval of a promotion or a catalogue version must come from a DIFFERENT
  operator than the submitter (`website_second_operator_needed`).
- Audit: every write adds a row to `website_changes` (append-only trigger) and a line in the operator
  trail (`support.recordOperatorAction`): ids, states, field names, version numbers. Never wording,
  amounts or notes. A trail failure is logged, never thrown.
- Pure rules (no Encore): `promotion-rule.ts`, `catalogue-rule.ts`, `status-rule.ts`, `provider-rule.ts`,
  `provider-catalogue.ts`, `placeholders.ts`, `catalogue-wire.ts`, `canonical.ts`. Test them directly.
- Encore's parser refuses `(typeof X)[number]` and `ReturnType<...>` in API types: declare unions and
  interfaces explicitly, and give each public response its own interface with `cacheControl`.
- jsonb reorders object keys: compare stored JSON with `sameJson` / `canonical`, never `JSON.stringify`.
- Money is integer minor units; the formatted strings come from `catalogue-wire.ts` (`formatFixed`, always
  two decimals). Yearly amounts come from `quotedPeriodMinor` (what billing charges), never a multiplication.
- THE one resolver: `catalogueInForce` (`catalogue-resolver.ts`). Flag `billing.catalogue.fromRecord` OFF
  (default everywhere) = the code price book; ON = the approved version in force. The public catalogue and
  the promotions' `{price}` / `{months}` read only it. Billing is NOT rewired: see README "Before the flag".
  Until then `chargedFromCodeProblems` keeps plan prices, founding terms and the trial of a version equal to
  what is charged; flip `BILLING_READS_RESOLVER` in the change that rewires billing.
- A status chip tied to an add-on that is not on sale (`launchState` soon / after_launch) can only be Coming.
  A provider's product status is read from the code (`INTEGRATIONS` or a status declared next to its proof);
  an operator edits only site fields.

## PII

| Data | Table | Class | Notes |
| --- | --- | --- | --- |
| Operator user ids (who created, submitted, approved, scheduled, ended, changed) | `website_promotions`, `website_status_chips`, `website_providers`, `website_catalogue_versions`, `website_changes` | internal | operators only (every operator reads, `website` writes); never in a public answer; the operator trail holds the same ids |
| Promotion words (tag, sentence, link, labels per language), targets, schedule | `website_promotions` | public once live | no personal data; placeholders are filled on the server from the price book and the founding count |
| Status chips and their notes | `website_status_chips` | public | the history keeps key, states and reason, never a note |
| Provider site wording, subprocessor flag, processing location, purpose | `website_providers` | public | feeds the trust pages; the product status is not stored |
| Price catalogue versions (the whole catalogue as JSON) | `website_catalogue_versions` | internal until approved, public once in force | integer minor units per currency; version 1 is imported by an operator, never by a migration |
| Change history (subject, key, states, field names, version numbers, reason) | `website_changes` | internal | append-only; never wording, amounts or notes |
