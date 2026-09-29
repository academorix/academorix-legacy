# person-registry — agent notes

- Never add a column holding a name, contact, photo or anything medical or safeguarding. The
  registry is a pointer.
- A lookup returns `{found}` and nothing else. It must behave the same for a wrong ID and a wrong
  DOB, and every lookup is logged with the hint (last 4 characters) only.
- The family decides. A staff grant (even `*`) is not a decision.
- Don't enable it by default: `PERSON_REGISTRY_ENABLED` stays false until the residency decision
  is recorded.

## PII

| Data                             | Table                                       | Class        | Notes                                                                                                                                                                   |
| -------------------------------- | ------------------------------------------- | ------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Date of birth                    | `persons.dob_hash`                          | pii (hashed) | SHA-256 salted with the ID; the plain DOB is never stored. Someone holding the ID could brute-force the ~36k plausible dates, so the ID + rate limit are the real guard |
| Home pointer                     | `persons.home_tenant_id`, `home_athlete_id` | internal     | never returned by a lookup                                                                                                                                              |
| Link request purpose (free text) | `link_requests.purpose`                     | pii          | shown to the family verbatim                                                                                                                                            |
| Lookup log                       | `lookup_log`                                | internal     | caller + last 4 characters of the queried id + outcome                                                                                                                  |
