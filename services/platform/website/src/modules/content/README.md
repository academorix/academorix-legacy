<!--
Academorix file contract:
Purpose: what the content module of platform/website is for, what it holds, its endpoints and permissions, and the personal data it touches.
Boundary: generated from the reviewed module map and the module's files by tools/scripts/module-readmes.mjs; change the map or the code, then run it again.
Runtime: none (documentation read by agents and reviewers).
Governing contract: docs/plans/member-standard-2026-11.md (section 3).
-->

# content

The content bridge over Sanity: pages, navigation structure, redirects, scheduled publishing, activity feed and fallback counters.

## What it holds

- actions: 1 file
- listeners: 1 file
- services: 4 files
- functions: 3 files
- drivers: 1 file
- errors: 1 file

## Endpoints and permissions

| Endpoint | Kind | Request | Permission |
|---|---|---|---|
| `content-activity` | action |  |  |

## Personal data (PII)

Rows of the service's `AGENTS.md` PII table that this module holds:

| Redirects (paths, who added: operator user id) | `website_redirects` | public once served | the landing edge reads paths only |

| Fallback and redirect-use counts (kind, path, language, day) | `website_content_counts` | internal | no visitor id, IP or user agent; purged after 90 days |

| A scheduled publish (page, languages, time, operator user id) | `website_page_schedules` | internal | removed when it runs or is dropped |

| Page words and the navigation | the content engine (Sanity), not here | public once published | Ops reads and writes them through the Ops token; only ids and field names are kept in Ops |
