<!--
Academorix file contract:
Purpose: what the site_control module of platform/website is for, what it holds, its endpoints and permissions, and the personal data it touches.
Boundary: generated from the reviewed module map and the module's files by tools/scripts/module-readmes.mjs; change the map or the code, then run it again.
Runtime: none (documentation read by agents and reviewers).
Governing contract: docs/plans/member-standard-2026-11.md (section 3).
-->

# site_control

What every other module shares: the operator gate and history writer, the ORM entities for all tables, the site language list and JSON comparison.

## What it holds

- models: 1 file
- services: 1 file
- functions: 2 files

## Endpoints and permissions

The endpoints of this service are declared in the files at the service root (`api*.ts`, or the generated `api.ts`); see the service's `README.md` and `AGENTS.md`.

## Personal data (PII)

Rows of the service's `AGENTS.md` PII table that this module holds:

| Operator user ids (who created, submitted, approved, scheduled, ended, changed) | `website_promotions`, `website_status_chips`, `website_providers`, `website_catalogue_versions`, `website_changes` | internal | operators only (every operator reads, `website` writes); never in a public answer; the operator trail holds the same ids |

| Change history (subject, key, states, field names, version numbers, reason) | `website_changes` | internal | append-only; never wording, amounts or notes |
