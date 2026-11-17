<!--
Academorix file contract:
Purpose: what the props module of coaching/studio is for, what it holds, its endpoints and permissions, and the personal data it touches.
Boundary: generated from the reviewed module map and the module's files by tools/scripts/module-readmes.mjs; change the map or the code, then run it again.
Runtime: none (documentation read by agents and reviewers).
Governing contract: docs/plans/member-standard-2026-11.md (section 3).
-->

# props

Studio props: a kit, ball, cones or trophy made from a reference image of an object by the prop provider and stored as a GLB, archived and never deleted.

## What it holds


## Endpoints and permissions

The endpoints of this service are declared in the files at the service root (`api*.ts`, or the generated `api.ts`); see the service's `README.md` and `AGENTS.md`.

## Personal data (PII)

Rows of the service's `AGENTS.md` PII table that this module holds:

| Studio props: kind, name, provider ref, image / model file ids, creator | `studio_props` | internal | an object, never a person; the academy's Studio users; archived, never deleted |
