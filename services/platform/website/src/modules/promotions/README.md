<!--
Academorix file contract:
Purpose: what the promotions module of platform/website is for, what it holds, its endpoints and permissions, and the personal data it touches.
Boundary: generated from the reviewed module map and the module's files by tools/scripts/module-readmes.mjs; change the map or the code, then run it again.
Runtime: none (documentation read by agents and reviewers).
Governing contract: docs/plans/member-standard-2026-11.md (section 3).
-->

# promotions

Announcement bars, pricing callouts and page banners an operator drafts, a second operator approves and the site shows, with live placeholder values.

## What it holds

- services: 1 file
- functions: 1 file

## Endpoints and permissions

The endpoints of this service are declared in the files at the service root (`api*.ts`, or the generated `api.ts`); see the service's `README.md` and `AGENTS.md`.

## Personal data (PII)

Rows of the service's `AGENTS.md` PII table that this module holds:

| Promotion words (tag, sentence, link, labels per language), targets, schedule | `website_promotions` | public once live | no personal data; placeholders are filled on the server from the price book and the founding count |
