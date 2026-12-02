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

## Product local stores (ACA-2653 R1)

`PRODUCT_LOCAL_STORES` (`src/core/site/product-local-stores.ts`) names, per product, the IndexedDB database and the
localStorage prefix an app keeps in the browser (today the Venue editor's tracing underlay and mirrored drafts).
Names only: the product's own code reads and writes, and a session end in any app deletes by these names without
importing the product's code. The names sit on people's devices; a test pins them. They live here, not in a figentra
package, because they carry the product's own names (ACA-385: the figentra packages hold no product literal).

## PII

| Data | Where | Notes |
| --- | --- | --- |
| Athlete and guardian shapes (names, date of birth, contact) | types and rules in `athletes.ts`, `people.ts`, `athlete-drafts.ts` | Type definitions only; values live in the owning service |
| Medical card, clearances, injuries | `medical.ts` | Special category; the rules describe status words, not diagnoses |
| Safeguarding cases | `safety.ts` | Special category; only the designated safeguarding lead rota reads them |
| Messages and attachments | `messaging.ts` | Bodies are safeguarding evidence; the rules set retention, never a copy |
| Signatures and document hashes | `documents.ts` | Signatures are immutable; device hints are stored hashed |
| Payments and amounts | `commerce/*`, `finance.ts` | Financial data, not personal by itself; bank details are masked |
