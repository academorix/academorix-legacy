<!--
Academorix file contract:
Purpose: what the moderation module of comms/community is for, what it holds, its endpoints and permissions, and the personal data it touches.
Boundary: generated from the reviewed module map and the module's files by tools/scripts/module-readmes.mjs; change the map or the code, then run it again.
Runtime: none (documentation read by agents and reviewers).
Governing contract: docs/plans/member-standard-2026-11.md (section 3).
-->

# moderation

Reports, the moderation queue and decisions, and the safeguarding lead's logged oversight reads, with the rule for when an item is still under review and the system hand-off of every child-safety report or escalation to a safeguarding case.

## What it holds

- services: 2 files

## Endpoints and permissions

The endpoints of this service are declared in the files at the service root (`api*.ts`, or the generated `api.ts`); see the service's `README.md` and `AGENTS.md`.

## Personal data (PII)

Rows of the service's `AGENTS.md` PII table that this module holds:

| Reports (reporter, reason, note, safety concern reference) | `reports` | **special** (safeguarding) | moderators see reasons and notes, never the reporter; the reporter can't read the outcome |

| Moderation trail (actor, action, reason) | `moderation_actions` | internal | moderators and the DSL; actor name anonymised on account erasure |
