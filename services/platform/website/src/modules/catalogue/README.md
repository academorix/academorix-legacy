<!--
Academorix file contract:
Purpose: what the catalogue module of platform/website is for, what it holds, its endpoints and permissions, and the personal data it touches.
Boundary: generated from the reviewed module map and the module's files by tools/scripts/module-readmes.mjs; change the map or the code, then run it again.
Runtime: none (documentation read by agents and reviewers).
Governing contract: docs/plans/member-standard-2026-11.md (section 3).
-->

# catalogue

The versioned price catalogue: draft, checks, second-operator approval, schedule, and the one resolver that decides whether billing-facing reads use the code book or the approved version.

## What it holds

- services: 1 file

## Endpoints and permissions

The endpoints of this service are declared in the files at the service root (`api*.ts`, or the generated `api.ts`); see the service's `README.md` and `AGENTS.md`.

## Personal data (PII)

Rows of the service's `AGENTS.md` PII table that this module holds:

| Price catalogue versions (the whole catalogue as JSON) | `website_catalogue_versions` | internal until approved, public once in force | integer minor units per currency; version 1 is imported by an operator, never by a migration |
