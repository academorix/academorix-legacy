# person-registry — agent notes

- Never add a column holding a name, contact, photo or anything medical or safeguarding. The
  registry is a pointer.
- A lookup returns `{found}` and nothing else. It must behave the same for a wrong ID and a wrong
  DOB, and every lookup is logged with the hint (last 4 characters) only.
- The family decides. A staff grant (even `*`) is not a decision.
- Cross-academy reads (`views.ts`): only after `effectiveLinkStatus === "approved"`, only through
  people's `shareableProfile`, and always through `readShared` / the granted fields before anything
  leaves — including the shared NAME shown on a sent link. A third academy gets `not_found`.
  `isolation.test.ts` pins this. Never cache or store what was read.
- Don't enable it by default: `personRegistryEnabled` (`lib/env-config.ts`) stays false until the residency decision
  is recorded.

## PII

| Data                             | Table                                       | Class        | Notes                                                                                                                                                                   |
| -------------------------------- | ------------------------------------------- | ------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Date of birth                    | `persons.dob_hash`                          | pii (hashed) | SHA-256 salted with the ID; the plain DOB is never stored. Someone holding the ID could brute-force the ~36k plausible dates, so the ID + rate limit are the real guard |
| Home pointer                     | `persons.home_tenant_id`, `home_athlete_id` | internal     | never returned by a lookup                                                                                                                                              |
| Link request purpose (free text) | `link_requests.purpose`                     | pii          | shown to the family verbatim                                                                                                                                            |
| Lookup log                       | `lookup_log`                                | internal     | caller + last 4 characters of the queried id + outcome                                                                                                                  |
| Shared record (read-through)     | none — read at request time                 | pii          | name / DOB / photo ref / sport history from the home academy (people), granted fields only, never stored; every read audited `person_link.shared_read`               |

## Generated files

- The service is declared in `service.declaration.ts` (literals only; the generator reads it, never runs it).
  `pnpm academorix gen service platform/identity/person-registry` writes `encore.service.ts`, `db.ts`, `orm.ts`, `cache.ts`,
  `audit-publish.ts`, `support-recorder.ts`, `cron.ts` and `api.ts`; `--check` exits 1 when one is stale, missing or edited by
  hand. **Never edit those eight files**: change the declaration and run the command. `erasure.ts` is hand-written
  (`erasure: { mode: "hand" }`: three explicit DELETEs on global tables) and stays.
- Generated endpoints: `registerPerson`, `sentLinks`, `decideLinkRequest`, `endLinkRequest`; their handlers are plain
  functions in `links.ts` (`(ctx, req, prepared) => { out, audit }` for a write), their wire types in `wire.ts`. The order in
  the generated wrapper is fixed and differs from the other services in two ways, both kept on purpose: `registryGate()` (the
  `personRegistryEnabled` switch) runs BEFORE the session is read, and `registerPerson` checks its input (athlete id,
  date format) BEFORE the permission. The permission is "held on any granted path" with the service's own stable code
  (`person_registry_missing_permission_<key>`); the tables are global, so the transaction is `withGlobal`, never
  `withTenant`. `order.test.ts` pins the order of the writes and the audit lines.
- The lookups and `requestLink` (the date of birth is checked against the stored hash; an audit line is written before a
  refusal is thrown; cross-service calls between transactions), `receivedLinks`, `linksOverview`, `sharedRecord`,
  `myAcademorixIds`, `runLinkExpiry` and the demo purges stay hand-written and are listed under `handWritten`. Do not move
  them onto the generator: the order of their steps is not one of its shapes.
- The lookup counter (`lookupCounter`) lives in `lookups.ts`, not in the generated `cache.ts`.
