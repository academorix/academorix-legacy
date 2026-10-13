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
