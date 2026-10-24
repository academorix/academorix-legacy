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
| `GET /forms/:key?version=` | a published version for a renderer, any member; never a draft |

Versions: a draft is always highest published + 1; publishing freezes it. Submission targets:
`people.registration`, `enrollment.application` (`domain.ts`).

Not built yet: the console editor (Settings → Forms, HeroUI Pro + dnd-kit), the renderers loading a
published form, registration / enrolment choosing a form (an academy setting) and storing the form
key + version with each submission, discarding a draft.
