<!--
Academorix file contract:
Purpose: what the presence module of platform/presence is for, what it holds, its endpoints and permissions, and the personal data it touches.
Boundary: generated from the reviewed module map and the module's files by tools/scripts/module-readmes.mjs; change the map or the code, then run it again.
Runtime: none (documentation read by agents and reviewers).
Governing contract: docs/plans/member-standard-2026-11.md (section 3).
-->

# presence

Who is viewing or editing a record: one authenticated presence stream, Rooms admitted by each record's owner, Participant state in the shared cache with a 30 second TTL, and cross-instance fan-out through the presence-fanout topic.

## What it holds

- events: 1 file
- listeners: 1 file
- functions: 1 file

## Endpoints and permissions

The endpoints of this service are declared in the files at the service root (`api*.ts`, or the generated `api.ts`); see the service's `README.md` and `AGENTS.md`.

## Personal data (PII)

Rows of the service's `AGENTS.md` PII table that this module holds:

| User id, display name, colour, state   | cache (`presence/p/…`, 30 s TTL); frames | pii   | shown only to Members admitted to the same Room (read permission on the record); never logged |

| AI participant (the Member's id + name, `agent: true`, working / idle) | cache (`presence/p/…` under `<userId>.ai`, 30 s TTL); frames | pii | same audience as the Member's own entry; no draft content; gone with the Member, the socket or Stop |

| Display name of the last editor        | `record_changed` frames (in transit)   | pii   | from studio's `record-changed` event; not stored                                         |
