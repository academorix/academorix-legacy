# @academorix/domain — agent rules

- Pure rules only: no I/O, no database, no network, no clock read without an injected time.
- Group rules by domain folder. A group imports `@academorix/domain` core (ids, tenancy) and nothing
  from another group's internals.
- Money is integer minor units. Never use floats.
- Medical, safeguarding and finance rules state their access in the code comment next to the rule.
  Visibility is enforced by the server and by `@academorix/iam`, not here.
- A product literal is a finding. The Academorix preset lives in its own file; shared rules take a
  definition.
- Never import from `services/` or `apps/`.

## PII

| Data | Where | Notes |
| --- | --- | --- |
| Athlete and guardian shapes (names, date of birth, contact) | types and rules in `athletes.ts`, `people.ts`, `athlete-drafts.ts` | Type definitions only; values live in the owning service |
| Medical card, clearances, injuries | `medical.ts` | Special category; the rules describe status words, not diagnoses |
| Safeguarding cases | `safety.ts` | Special category; only the designated safeguarding lead rota reads them |
| Messages and attachments | `messaging.ts` | Bodies are safeguarding evidence; the rules set retention, never a copy |
| Signatures and document hashes | `documents.ts` | Signatures are immutable; device hints are stored hashed |
| Payments and amounts | `commerce/*`, `finance.ts` | Financial data, not personal by itself; bank details are masked |
| Identity verification (KYC + KYB) | `identity-verification/` | Contract only (ADR 0012): no field for a document number, image, selfie or biometric; restricted reasons stripped by `safeReasons`; registry numbers and party names are restricted business data |
