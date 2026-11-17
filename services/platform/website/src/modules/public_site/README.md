<!--
Academorix file contract:
Purpose: what the public_site module of platform/website is for, what it holds, its endpoints and permissions, and the personal data it touches.
Boundary: generated from the reviewed module map and the module's files by tools/scripts/module-readmes.mjs; change the map or the code, then run it again.
Runtime: none (documentation read by agents and reviewers).
Governing contract: docs/plans/member-standard-2026-11.md (section 3).
-->

# public_site

The sign-in-free, rate-limited endpoints the marketing site reads, and the per-visitor limits behind them.

## What it holds

- services: 1 file
- functions: 1 file

## Endpoints and permissions

The endpoints of this service are declared in the files at the service root (`api*.ts`, or the generated `api.ts`); see the service's `README.md` and `AGENTS.md`.

## Personal data (PII)

No row of the service's `AGENTS.md` PII table is assigned to this module by its map; see that table for the service as a whole.
