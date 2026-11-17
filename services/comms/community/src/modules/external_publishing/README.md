<!--
Academorix file contract:
Purpose: what the external_publishing module of comms/community is for, what it holds, its endpoints and permissions, and the personal data it touches.
Boundary: generated from the reviewed module map and the module's files by tools/scripts/module-readmes.mjs; change the map or the code, then run it again.
Runtime: none (documentation read by agents and reviewers).
Governing contract: docs/plans/member-standard-2026-11.md (section 3).
-->

# external_publishing

Sharing one staff post's text to the academy's own public social channels through Buffer (CD-22): status, the per-post check of every refusal, publish, the list of sends, and the records kept after a send (take-down marks, the durable take-down notice, resolving a send nobody answered).

## What it holds

- services: 2 files
- drivers: 3 files

## Endpoints and permissions

The endpoints of this service are declared in the files at the service root (`api*.ts`, or the generated `api.ts`); see the service's `README.md` and `AGENTS.md`.

## Personal data (PII)

Rows of the service's `AGENTS.md` PII table that this module holds:

| Posts shared to social channels (post id, provider, channel id + name, mode, state, tagged athlete ids at send time, sender id + name and their "names no untagged athlete" confirmation, when, when the take-down notice went; no text, media or token) | `external_publications` | pii (sender name) | owners / admins (`community.publish_external`) and settings viewers; sender name anonymised on account erasure; **kept after the post is deleted** (the text is still on the channel, and a later consent withdrawal must find it), deleted on academy erasure |

| The academy's Buffer API key | `services/platform/settings` `secret_values` (sealed under the academy data key) | **secret** | write-only: never returned, logged or audited; read by this service only, per request |
