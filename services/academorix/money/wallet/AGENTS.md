# wallet — agent guide

Apple / Google Wallet passes (row 2.21, ADR 0023). Product-agnostic: it says which record a QR
stands for; the caller decides what that permits.

- Tenant, holder and relationships come from `AuthData` / `people.relationships` only. `withTenant` + RLS ENABLE + FORCE.
- The QR is `awp1.<random>`; store only `hashToken(token)`. Never log, audit or persist the token.
- `domain.ts` is pure (token, pass.json, manifest, zip, Google payload); `apple.ts` signs, `google.ts` builds the save link.
- Secrets (`secrets.ts`): eight names, values set by a human. An unset provider is left out, never an error.
- Kinds: `membership` (names an athlete) and the holder's own `staff_id` (staff only, `holdsStaffRole`) and `loyalty` (any member), FA-9a; an own pass has `subject_id` NULL and the wire's `subjectId` is the holder (a DB check keeps the two apart).
- Audit: `wallet_pass.issued`, `wallet_pass.revoked` — ids and kind only.

## Generated files

- The service is declared in `service.declaration.ts` (literals only; the generator reads it, never runs it).
  `pnpm academorix gen service academorix/money/wallet` writes `encore.service.ts`, `db.ts`, `orm.ts`, `cache.ts`,
  `audit-publish.ts`, `erasure.ts` and `api.ts`; `--check` exits 1 when one is stale, missing or edited by hand.
  **Never edit those seven files**: change the declaration and run the command.
- Generated endpoints: `listPasses` and `revokePass`; their handlers are plain functions in `passes.ts`
  (`(ctx, req, prepared) => { out, audit }` for the write, `(ctx) => out` for the read), their wire types in `wire.ts`.
  The order in the generated wrapper is fixed: session, input check (the pass id), key and replay, one transaction
  (the holder-or-owner/admin rule is read from the row there), audit only on a change.
- `issuePass` (`issue.ts`) and `resolvePass` (`resolve.ts`) are written by hand and listed under `handWritten`:
  `issuePass` calls people and tenancy before its transaction, audits two actions and builds the answer with the
  provider secrets after the audit; `resolvePass` is an internal POST that reads. `secrets.ts`, `apple.ts` and
  `google.ts` are never generated (secret names and values stay out of the generator).

## PII

| Data | Where | Notes |
| --- | --- | --- |
| Pass (holder user id, athlete id, kind, status, token hash) | `wallet_passes` | holder and owner / admin; no name, DOB or token |
| Athlete FIRST NAME only (never the family name) + academy name on the pass face (owner, 18 Nov; `passMemberName`) | the .pkpass / Google object only, never stored here | shown on the holder's phone; never in the QR |
| The holder's own FIRST NAME (staff ID, loyalty card; `ownPassMemberName`, from the session's display name) | the .pkpass / Google object only, never stored here | shown on the holder's phone; never in the QR |
| Issue response (token, .pkpass) | idempotency cache, 24 h | replayed only to the same caller and key |
