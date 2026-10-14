# @academorix/forms — agent rules

- Declare every form with `defineForm`. Validation is the zod schema; a field list alone is not
  enough.
- Server errors map through `serverErrorToFieldErrors`. Never show a raw server message as a field
  error.
- Money fields are integer minor units (`toMinorUnits`). Never a float.
- The forms validate and shape data only. Nothing here stores a submission or logs one.
- Shared schemas in `./schemas` are the single definition for landing, branch, pickup and
  registration forms. An app does not redefine them.
- Never import from `services/` or `apps/`.

## PII

| Data | Where | Notes |
| --- | --- | --- |
| Work email, phone, consent to contact (landing and lead forms) | `schemas/landing.ts`, field kinds `email` and `phone` | Validated here; stored by the owning service only after consent |
| Child name and date of birth, marketing consent (registration request) | `schemas/registration-request.ts` | A child's data; validated here and sent to the academy by the caller |
| Pickup person name, phone, relationship | `schemas/pickup-person.ts` | Safeguarding record; the schema does not persist it |
| Hirer email and phone (facility booking) | `schemas/facility-booking.ts` | Validated only; nothing is stored here |
