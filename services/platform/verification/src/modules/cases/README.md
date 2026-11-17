<!--
Academorix file contract:
Purpose: what the cases module of platform/verification is for, what it holds, its endpoints and permissions, and the personal data it touches.
Boundary: generated from the reviewed module map and the module's files by tools/scripts/module-readmes.mjs; change the map or the code, then run it again.
Runtime: none (documentation read by agents and reviewers).
Governing contract: docs/plans/member-standard-2026-11.md (section 3).
-->

# cases

Provider-neutral identity checks of one person: the case, its attempts, consent, the provider session, the signed provider webhook, the verified badge, the owner-asked request, the evidence-retention job, and the Didit adapter behind the kill switch.

## What it holds

- actions: 1 file
- events: 1 file
- services: 1 file
- drivers: 2 files

## Endpoints and permissions

| Endpoint | Kind | Request | Permission |
|---|---|---|---|
| `evidence-retention` | action |  |  |

The table lists the endpoints declared in this module's per-action files. An endpoint declared by a hand-written file stays at the service root (Encore names a client type by the directory that declares it): see the service's `README.md`.

## Personal data (PII)

Rows of the service's `AGENTS.md` PII table that this module holds:

| Case (subject user id, purpose, claimed country, status, safe reason) | `verification_cases` | subject and owner / admin only; no name, DOB or document number |

| Provider session id, attempt result | `verification_attempts` | ids and normalized result only |

| Evidence reference + deletion deadline | `verification_evidence` | a pointer to provider-held evidence, never the evidence |

| Consent (who, notice version, locale, time) | `verification_consents` | append-only; withdrawal sets `withdrawn_at` |

| Webhook ledger (provider event key) | `verification_webhook_events` | global, no personal data |
