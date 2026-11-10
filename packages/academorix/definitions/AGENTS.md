# @academorix/definitions — agent rules

- This package is product code. The factories it uses (`defineEvents`, `defineForm`) live in
  `@academorix/analytics` and `@academorix/forms`, which name no product; do not add an event name,
  a schema or a product word there.
- Analytics events carry no personal data: catalogued prop kinds only. Person and athlete ids are
  redacted by the tracker; never add a prop that could hold a name, an email, a phone or a date.
- Form schemas validate; they never store. Messages match the surface that renders them.
- Never import from `services/` or `apps/`.

## PII

| Data | Where | Notes |
| --- | --- | --- |
| Work email, phone, consent to contact (landing and lead forms) | `src/forms/landing.ts` | Validated here; stored by the owning service only after consent |
| Child name and date of birth, marketing consent (registration request) | `src/forms/registration-request.ts` | A child's data; validated here and sent to the academy by the caller |
| Pickup person name, phone, relationship | `src/forms/pickup-person.ts` | Safeguarding record; the schema does not persist it |
| Hirer email and phone (facility booking) | `src/forms/facility-booking.ts` | Validated only; nothing is stored here |
| Analytics event props | `src/events/catalog.ts` | No personal data: enums, numbers, booleans, public ids, scrubbed labels and normalised paths only |
