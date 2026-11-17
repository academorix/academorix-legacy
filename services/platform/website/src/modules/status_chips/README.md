<!--
Academorix file contract:
Purpose: what the status_chips module of platform/website is for, what it holds, its endpoints and permissions, and the personal data it touches.
Boundary: generated from the reviewed module map and the module's files by tools/scripts/module-readmes.mjs; change the map or the code, then run it again.
Runtime: none (documentation read by agents and reviewers).
Governing contract: docs/plans/member-standard-2026-11.md (section 3).
-->

# status_chips

The Live, Beta or Coming chips shown beside products, with the code ceiling and the owner's overrides.

## What it holds


## Endpoints and permissions

The endpoints of this service are declared in the files at the service root (`api*.ts`, or the generated `api.ts`); see the service's `README.md` and `AGENTS.md`.

## Personal data (PII)

Rows of the service's `AGENTS.md` PII table that this module holds:

| Status chips and their notes | `website_status_chips` | public | the history keeps key, states and reason, never a note |
