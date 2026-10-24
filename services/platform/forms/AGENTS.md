# forms — agent guide

Academy-authored forms (row 12.37, ADR 0027). The document format and compiler are
`@academorix/forms/stored`; this service owns storage, versions and who may read what.

- Tenant and editor come from `AuthData` only. `form_definitions`: `withTenant` + RLS ENABLE + FORCE.
- Every document goes through `prepareDocument` (schema + target list) on save **and** publish.
- A published row is never changed. One draft per key; its version is highest published + 1.
- `getPublishedForm` returns published rows only — a draft never reaches a family.
- Submissions are not stored here: the target's owner stores answers with the form key + version.
- Audit: `form_definition.draft_saved / published / draft_discarded` — key, version, field count; never content.
- Secrets: none.

## PII

| Data | Where | Notes |
| --- | --- | --- |
| Form definitions (labels, options, rules) | `form_definitions` | academy-authored content; no personal data expected |
| Editor / publisher user ids | `form_definitions` | ids only |
