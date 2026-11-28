# forms — agent guide

Academy-authored forms (row 12.37, ADR 0027). The document format and compiler are
`@academorix/forms/stored`; this service owns storage, versions and who may read what.

- Tenant and editor come from `AuthData` only. `form_definitions`: `withTenant` + RLS ENABLE + FORCE.
- Every document goes through `prepareDocument` (schema + target list) on save **and** publish.
- A published row is never changed. One draft per key; its version is highest published + 1.
- `getPublishedForm` returns published rows only — a draft never reaches a family.
- Submissions are not stored here: the target's owner stores answers with the form key + version.
- Two kinds share `form_definitions` (IN-10): `form` and `checklist`. Every form query names `kind: "form"`, every
  checklist query `kind: "checklist"` (`checklists.ts`); a key is held by one kind (`refuseOtherKind`). A checklist
  goes through `prepareChecklist` (`checklist.ts`) on save **and** publish; publish fixes `content_hash`. Never add a
  second form builder: a new checklist need is a field or rule in `checklist.ts`.
- Audit: `form_definition.draft_saved / published / draft_discarded` — key, version, field count; never content.
- Secrets: none.

## PII

| Data | Where | Notes |
| --- | --- | --- |
| Form definitions (labels, options, rules) | `form_definitions` | academy-authored content; no personal data expected |
| Editor / publisher user ids | `form_definitions` | ids only |

## Generated files

- The service is declared in `service.declaration.ts` (literals only; the generator reads it, never runs it).
  `node tools/scripts/gen-service.mjs platform/forms` writes `encore.service.ts`, `db.ts`, `orm.ts`, `cache.ts`,
  `audit-publish.ts`, `erasure.ts` and `api.ts`; `--check` exits 1 when one is stale, missing or edited by hand.
  **Never edit those seven files**: change the declaration and run the command.
- A new endpoint is declared there too (its handler is a plain function in `definitions.ts`:
  `(ctx, req, prepared) => { out, audit }` for a write, `(ctx, req, prepared) => out` for a read); the two internal
  endpoints (`formForTarget`, `checkSubmission`, in `internal.ts`) are listed under `handWritten`. The order in the
  generated wrapper is fixed: permission, input checks, key and replay, one transaction, audit.
- The permission is checked at the academy **root** (`academyRoot` in `definitions.ts`, named as every permission's
  `scope`), never "anywhere the caller holds it". Do not change a permission to `scope: null`. `order.test.ts` pins
  this, the order of the writes and the audit of an unassign that changes nothing.
- Wire types (and the request interfaces the typed client names) live in `wire.ts`.
