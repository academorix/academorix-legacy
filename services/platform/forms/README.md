# forms

Academy-authored, versioned forms (row 12.37, ADR 0027, decision D-5). Stores the
`@academorix/forms` `StoredForm` document; the web and native renderers compile it with
`formFromStored`.

| Endpoint | What |
| --- | --- |
| `GET /forms` | every form key: latest published version, open draft (`settings.tenant.view`) |
| `GET /forms/:key/draft` | the open draft (`settings.tenant.view`) |
| `PUT /forms/:key/draft` | save the draft; takes the next version (`settings.tenant.edit`, `Idempotency-Key`) |
| `PUT /forms/:key/publish` | publish the open draft (`settings.tenant.edit`, `Idempotency-Key`) |
| `DELETE /forms/:key/draft` | discard the open draft; published versions stay (`settings.tenant.edit`, `Idempotency-Key`) |
| `PUT /forms/targets/:target` | which published form a target asks, or none (`settings.tenant.edit`, `Idempotency-Key`) |
| `GET /forms/:key?version=` | a published version for a renderer, any member; never a draft |
| internal `formForTarget` | the assigned form's latest published version (people's registration options) |
| internal `checkSubmission` | answers checked against a published version of the assigned form; cleaned values back |

## Checklists (one checklist engine, IN-10)

Inspection modules, academy self-assessments and Workforce checklists are a **kind** of document on this
service, never a second form builder (asks A2 to A5, A9 and A10 of `docs/oversight/BACKEND-BRIEF.md` section 8).
`form_definitions.kind` is `form` (as above) or `checklist`; a key is held by one kind
(`forms_key_held_by_another_kind`). A checklist document is one module (`checklist.ts`): items with an answer type,
evidence rule, severity and reply time, gate, pillar and weight, standard and clause, guidance per locale and a
condition on the academy's facts; locale keys accept `fil`, `zh-Hans`, `pt-BR`. Publishing freezes it and fixes its
`contentHash` (sha256 of the canonical JSON), which a visit pins and a phone sends back as its `etag`.

| Endpoint | What |
| --- | --- |
| `GET /forms/checklists` | every checklist key: latest published version, open draft, item count (`settings.tenant.view`) |
| `GET /forms/checklists/:key/draft` | the open draft (`settings.tenant.view`) |
| `PUT /forms/checklists/:key/draft` | save the draft at the next version (`settings.tenant.edit`, `Idempotency-Key`) |
| `PUT /forms/checklists/:key/publish` | publish the draft and fix its content hash (`settings.tenant.edit`, `Idempotency-Key`) |
| `DELETE /forms/checklists/:key/draft` | discard the open draft (`settings.tenant.edit`, `Idempotency-Key`) |
| `GET /forms/checklists/:key?version=` | a published version with its content hash, any member; never a draft |

The item shape is the one `@academorix/oversight-api` reads (`ChecklistPackItem`); what an answer means
(outcome, evidence, finding) stays the pure `@academorix/oversight-api/checklist` that the phone and the server run:
forms validates the definition, the consumer stores the answers (A9, ADR 0027 decision 7). A checklist never
reaches a submission target (`formForTarget`, `checkSubmission` and the form routes read `kind = 'form'` only).
Not here yet: an authority owner that is not a tenant (A1, the owner's choice), four-eyes publish (A6), a diff of
two versions (A7) and a `forms` route owner behind Oversight's base path (A11).

Versions: a draft is always highest published + 1; publishing freezes it. Submission targets:
`people.registration`, `enrollment.application` (`domain.ts`).

Registration (`people.registration`): the options carry the assigned form; the family app draws it with
the native renderer (`apps/mobile/components/shared/stored-form-fields.tsx`) and sends the answers
with the form key + version; people stores them on the request (`registrations.form_*`) and the
console review shows them with that version's labels (`describeSubmission`). `enrollment.application`
has no separate flow yet (the family's enrolment request is the registration), so Settings → Forms
offers assignment for registration only.

## Generated files

`service.declaration.ts` declares the service (name, middlewares, database, idempotency, audit, erasure, the seven
exposed endpoints). `node tools/scripts/gen-service.mjs platform/forms` turns it into `encore.service.ts`, `db.ts`,
`orm.ts`, `cache.ts`, `audit-publish.ts`, `erasure.ts` and `api.ts`; add `--check` to verify them (exit 1 if one is
stale, missing or edited by hand). These seven files are generated: edit the declaration, never them. Endpoint bodies
are the handlers in `definitions.ts` (with the root-scope permission rule and the input checks), the wire types are in
`wire.ts` and the two internal endpoints are written by hand in `internal.ts`.
