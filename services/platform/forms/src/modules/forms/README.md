<!--
Academorix file contract:
Purpose: what the forms module of platform/forms is for, what it holds, its endpoints and permissions, and the personal data it touches.
Boundary: generated from the reviewed module map and the module's files by tools/scripts/module-readmes.mjs; change the map or the code, then run it again.
Runtime: none (documentation read by agents and reviewers).
Governing contract: docs/plans/member-standard-2026-11.md (section 3).
-->

# forms

Academy-authored, versioned forms: drafts and published versions of the StoredForm document, the assignment of a published form to a submission target, and the two internal endpoints the target's owner uses to fetch the assigned form and check answers against it.

## What it holds

- actions: 5 files
- queries: 3 files
- services: 1 file
- functions: 1 file

## Endpoints and permissions

| Endpoint | Kind | Request | Permission |
|---|---|---|---|
| `assignForm` | action | `PUT /forms/targets/:target` | `settings.tenant.edit` |
| `discardDraft` | action | `DELETE /forms/:key/draft` | `settings.tenant.edit` |
| `forms-internal` | action |  |  |
| `publishForm` | action | `PUT /forms/:key/publish` | `settings.tenant.edit` |
| `saveDraft` | action | `PUT /forms/:key/draft` | `settings.tenant.edit` |
| `getDraft` | query | `GET /forms/:key/draft` | `settings.tenant.view` |
| `getPublishedForm` | query | `GET /forms/:key` | `member` |
| `listForms` | query | `GET /forms` | `settings.tenant.view` |

The table lists the endpoints declared in this module's per-action files. An endpoint declared by a hand-written file stays at the service root (Encore names a client type by the directory that declares it): see the service's `README.md`.

## Personal data (PII)

Rows of the service's `AGENTS.md` PII table that this module holds:

| Form definitions (labels, options, rules) | `form_definitions` | academy-authored content; no personal data expected |

| Editor / publisher user ids | `form_definitions` | ids only |
