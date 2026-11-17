<!--
Academorix file contract:
Purpose: what the wallet module of platform/wallet is for, what it holds, its endpoints and permissions, and the personal data it touches.
Boundary: generated from the reviewed module map and the module's files by tools/scripts/module-readmes.mjs; change the map or the code, then run it again.
Runtime: none (documentation read by agents and reviewers).
Governing contract: docs/plans/member-standard-2026-11.md (section 3).
-->

# wallet

Apple Wallet and Google Wallet membership passes: an opaque revocable QR token (only its SHA-256 stored), issue, list, revoke and desk resolve, with provider signing and tenant erasure.

## What it holds

- actions: 1 file
- queries: 1 file
- services: 1 file
- drivers: 2 files

## Endpoints and permissions

| Endpoint | Kind | Request | Permission |
|---|---|---|---|
| `revokePass` | action | `PUT /wallet/passes/:id/revoke` | `member` |
| `listPasses` | query | `GET /wallet/passes` | `member` |

The table lists the endpoints declared in this module's per-action files. An endpoint declared by a hand-written file stays at the service root (Encore names a client type by the directory that declares it): see the service's `README.md`.

## Personal data (PII)

Rows of the service's `AGENTS.md` PII table that this module holds:

| Pass (holder user id, athlete id, kind, status, token hash) | `wallet_passes` | holder and owner / admin; no name, DOB or token |

| Athlete name + academy name on the pass face | the .pkpass / Google object only, never stored here | shown on the holder's phone; never in the QR |

| Issue response (token, .pkpass) | idempotency cache, 24 h | replayed only to the same caller and key |
