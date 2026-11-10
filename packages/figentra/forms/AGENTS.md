# @academorix/forms — agent rules

- Declare every form with `defineForm`. Validation is the zod schema; a field list alone is not
  enough.
- Server errors map through `serverErrorToFieldErrors`. Never show a raw server message as a field
  error.
- Money fields are integer minor units (`toMinorUnits`). Never a float.
- The forms validate and shape data only. Nothing here stores a submission or logs one.
- This package names no product and holds no product schema. The landing, branch, pickup and
  registration schemas live in the product's package (`@academorix/definitions/forms`), which is
  their single definition; an app does not redefine them.
- Never import from `services/` or `apps/`.
- Tenant-authored forms (spec 056 D2) are a `StoredForm` document validated by `storedFormSchema`
  and compiled by `formFromStored` into a normal `defineForm` definition. Keep the document closed:
  no tenant regex, no expressions; a breaking shape change bumps `STORED_FORM_FORMAT`.

## PII

| Data | Where | Notes |
| --- | --- | --- |
| Values typed into a form (field kinds `email`, `phone`, `date`, free text) | in memory, in the rendering app | Validated and shaped here; nothing is stored or logged by this package. The product's schemas and their PII rows are in `@academorix/definitions` |
