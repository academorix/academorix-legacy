<!--
Academorix file contract:
Purpose: what the live module of comms/community is for, what it holds, its endpoints and permissions, and the personal data it touches.
Boundary: generated from the reviewed module map and the module's files by tools/scripts/module-readmes.mjs; change the map or the code, then run it again.
Runtime: none (documentation read by agents and reviewers).
Governing contract: docs/plans/member-standard-2026-11.md (section 3).
-->

# live

Live sessions behind the video-provider interface (preflight, start, watch, end, pause under child-safety review, replay) and the Cloudflare Stream adapter, the fake and the provider registry (ADR 0034).

## What it holds

- services: 1 file
- drivers: 3 files

## Endpoints and permissions

The endpoints of this service are declared in the files at the service root (`api*.ts`, or the generated `api.ts`); see the service's `README.md` and `AGENTS.md`.

## Personal data (PII)

Rows of the service's `AGENTS.md` PII table that this module holds:

| Live session (title, starter, camera confirmation: who + when + count) | `live_sessions` | pii | no stream key is ever stored; starter name anonymised on account erasure |
