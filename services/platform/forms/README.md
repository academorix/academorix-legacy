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

Versions: a draft is always highest published + 1; publishing freezes it. Submission targets:
`people.registration`, `enrollment.application` (`domain.ts`).

Registration (`people.registration`): the options carry the assigned form; the family app draws it with
the native renderer (`apps/academorix/mobile/src/components/shared/stored-form-fields.tsx`) and sends the answers
with the form key + version; people stores them on the request (`registrations.form_*`) and the
console review shows them with that version's labels (`describeSubmission`). `enrollment.application`
has no separate flow yet (the family's enrolment request is the registration), so Settings → Forms
offers assignment for registration only.

## Generated files

`service.declaration.ts` declares the service (name, middlewares, database, idempotency, audit, erasure, the seven
exposed endpoints). `pnpm academorix gen service platform/forms` turns it into `encore.service.ts`, `db.ts`,
`orm.ts`, `cache.ts`, `audit-publish.ts`, `erasure.ts` and `api.ts`; add `--check` to verify them (exit 1 if one is
stale, missing or edited by hand). These seven files are generated: edit the declaration, never them. Endpoint bodies
are the handlers in `definitions.ts` (with the root-scope permission rule and the input checks), the wire types are in
`wire.ts` and the two internal endpoints are written by hand in `internal.ts`.
