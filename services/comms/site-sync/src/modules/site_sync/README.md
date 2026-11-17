<!--
Academorix file contract:
Purpose: what the site_sync module of comms/site-sync is for, what it holds, its endpoints and permissions, and the personal data it touches.
Boundary: generated from the reviewed module map and the module's files by tools/scripts/module-readmes.mjs; change the map or the code, then run it again.
Runtime: none (documentation read by agents and reviewers).
Governing contract: docs/plans/member-standard-2026-11.md (section 3).
-->

# site_sync

The academy website's shared live draft: members with site.content.edit edit one Yjs document together over the /website/sync stream, with per-instance hubs, a shared-cache relay and persistence through marketing's internal endpoints.

## What it holds

- events: 1 file
- listeners: 1 file

## Endpoints and permissions

The endpoints of this service are declared in the files at the service root (`api*.ts`, or the generated `api.ts`); see the service's `README.md` and `AGENTS.md`.

## Personal data (PII)

Rows of the service's `AGENTS.md` PII table that this module holds:

| Shared draft content (the academy's public words, chosen record refs) | memory per instance; relay log (60 s) | public | the draft as 3a stores it; persisted only by marketing |

| Display name, user id, colour, selected section id | frames + relay log (60 s) | pii | admitted members of the same academy's draft only; never persisted |
