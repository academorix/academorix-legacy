<!--
Academorix file contract:
Purpose: what the studio_sync module of coaching/studio-sync is for, what it holds, its endpoints and permissions, and the personal data it touches.
Boundary: generated from the reviewed module map and the module's files by tools/scripts/module-readmes.mjs; change the map or the code, then run it again.
Runtime: none (documentation read by agents and reviewers).
Governing contract: docs/plans/member-standard-2026-11.md (section 3).
-->

# studio_sync

Live Boards: a Coach Studio board edited by several coaches at once as a Yjs document over one WebSocket stream, with remote cursors, per-instance fan-out and persistence through studio's internal endpoints.

## What it holds

- events: 1 file
- listeners: 1 file

## Endpoints and permissions

The endpoints of this service are declared in the files at the service root (`api*.ts`, or the generated `api.ts`); see the service's `README.md` and `AGENTS.md`.

## Personal data (PII)

Rows of the service's `AGENTS.md` PII table that this module holds:

| Board content (athlete ids on tokens, labels, coach notes) | memory per instance; relay log (60 s) | pii      | same audience as the board (studio's read check); persisted only by studio                 |

| Cursor, selection, display name, user id          | frames + relay log (60 s)             | pii      | admitted Members of the same board only; never persisted                                    |

| AI cursor + drafting element ids (`aware.ai`), sender peer key (`update.from`) | frames + relay log (60 s) | internal | admitted Members of the same board only; ids and metres, never a draft's content; never persisted |
