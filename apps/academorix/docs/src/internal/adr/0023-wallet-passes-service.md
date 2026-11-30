# 0023 — Wallet passes: `services/platform/wallet`

- Status: Proposed (the owner provides the Apple Pass Type ID certificate and the Google Wallet issuer account)
- Date: 2026-10-17
- Deciders: the owner (spec 056 brief §21, decision D9); REMAINING-TASKS row 2.21
- Builds on: ADR 0010 (placement), the service checklist, the front-desk pass scan (`services/academy/front-desk/passes.ts`)

## Context

Families want the athlete's membership card in Apple Wallet and Google Wallet, scanned at the desk
for check-in. Spec 056 D9 fixes the rule: the QR is a **signed revocable token**, with no personal
data in the code. Nothing in the backend issues passes today.

## Decision

1. **Placement.** One Encore service, `services/platform/wallet`, own database, inside the one
   Encore app. A second Figentra product needs a membership pass verbatim, so it is `platform`. It
   reads the caller's relationships and the athlete's name through `people.relationships` /
   `people.athleteSummaries`, the same internal reads `person-registry` and `notifications` already make.
2. **The QR is an opaque token, not a signed payload.** `awp1.` + 256 random bits. The service keeps
   only its SHA-256 (`wallet_passes.token_hash`), so a database read cannot mint a working code.
   An opaque token beats a signed JWT here: it is short (a dense QR scans badly), carries nothing a
   photo of the card could leak, and revocation is a row update with no key rotation or deny list.
3. **Revocation is authoritative at the scan.** `PUT /wallet/passes/:id/revoke`, and issuing again
   for the same athlete and holder, revoke the row; `resolvePass` answers `not_found` for a revoked,
   unknown or other academy's token. A copy of the pass left on a phone stops working at the desk
   even before the wallet app learns about it.
4. **Who may hold a pass.** The athlete themself or one of their guardians (from `people.relationships`);
   anyone else gets `not_found`. One active pass per athlete per holder (partial unique index).
5. **Providers are optional per environment.** Apple: a .pkpass (generic style) signed with a detached
   PKCS#7 by the Pass Type ID certificate (`node-forge`; the zip container is written in-house, stored
   entries only). Google: a `savetopay` JWT (RS256, `jose`) with an inline generic class. When a
   provider's secrets are unset, the issue response leaves that provider out; the token still works.
6. **Tenancy and audit.** `wallet_passes` is tenant-owned: `withTenant` + RLS ENABLE + FORCE.
   `wallet_pass.issued` / `wallet_pass.revoked` audit ids and kind, never the token.

## Consequences

- The token is returned once, at issue; a lost pass is re-issued, which revokes the old one.
- Not in this slice: pushing a revocation to the wallet apps (Apple PassKit web service +
  APNs, Google `genericobject` PATCH to `EXPIRED`), reservation passes, the desk scanner calling
  `resolvePass`, and the mobile / console "Add to Wallet" buttons.
- The owner sets eight secrets (see `services/README.md`) and creates the Pass Type ID and Google
  Wallet issuer account.
