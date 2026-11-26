# wallet — agent guide

Apple / Google Wallet passes (row 2.21, ADR 0023). Product-agnostic: it says which record a QR
stands for; the caller decides what that permits.

- Tenant, holder and relationships come from `AuthData` / `people.relationships` only. `withTenant` + RLS ENABLE + FORCE.
- The QR is `awp1.<random>`; store only `hashToken(token)`. Never log, audit or persist the token.
- `domain.ts` is pure (token, pass.json, manifest, zip, Google payload); `apple.ts` signs, `google.ts` builds the save link.
- Secrets (`secrets.ts`): eight names, values set by a human. An unset provider is left out, never an error.
- Kinds: `membership` (names an athlete) and the holder's own `staff_id` (staff only, `holdsStaffRole`) and `loyalty` (any member), FA-9a; an own pass has `subject_id` NULL and the wire's `subjectId` is the holder (a DB check keeps the two apart).
- Audit: `wallet_pass.issued`, `wallet_pass.revoked` — ids and kind only.

## PII

| Data | Where | Notes |
| --- | --- | --- |
| Pass (holder user id, athlete id, kind, status, token hash) | `wallet_passes` | holder and owner / admin; no name, DOB or token |
| Athlete FIRST NAME only (never the family name) + academy name on the pass face (owner, 18 Nov; `passMemberName`) | the .pkpass / Google object only, never stored here | shown on the holder's phone; never in the QR |
| The holder's own FIRST NAME (staff ID, loyalty card; `ownPassMemberName`, from the session's display name) | the .pkpass / Google object only, never stored here | shown on the holder's phone; never in the QR |
| Issue response (token, .pkpass) | idempotency cache, 24 h | replayed only to the same caller and key |
