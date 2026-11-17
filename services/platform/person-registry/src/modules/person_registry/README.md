<!--
Academorix file contract:
Purpose: what the person_registry module of platform/person-registry is for, what it holds, its endpoints and permissions, and the personal data it touches.
Boundary: generated from the reviewed module map and the module's files by tools/scripts/module-readmes.mjs; change the map or the code, then run it again.
Runtime: none (documentation read by agents and reviewers).
Governing contract: docs/plans/member-standard-2026-11.md (section 3).
-->

# person_registry

The Academorix ID registry outside every tenant: issuing an ID with a salted date-of-birth hash and the home pointer, rate-limited lookups that answer found or not, family-consented link requests with a field allowlist, the read-through of a shared record, the family and academy views, and the 14-day link expiry.

## What it holds

- actions: 3 files
- queries: 1 file
- services: 1 file

## Endpoints and permissions

| Endpoint | Kind | Request | Permission |
|---|---|---|---|
| `decideLinkRequest` | action | `POST /person-registry/link-requests/:id/decide` | `member` |
| `endLinkRequest` | action | `POST /person-registry/link-requests/:id/end` | `member` |
| `registerPerson` | action | `POST /person-registry/persons` | `athletes.edit` |
| `sentLinks` | query | `GET /person-registry/link-requests/sent` | `person_links.view` |

The table lists the endpoints declared in this module's per-action files. An endpoint declared by a hand-written file stays at the service root (Encore names a client type by the directory that declares it): see the service's `README.md`.

## Personal data (PII)

Rows of the service's `AGENTS.md` PII table that this module holds:

| Date of birth                    | `persons.dob_hash`                          | pii (hashed) | SHA-256 salted with the ID; the plain DOB is never stored. Someone holding the ID could brute-force the ~36k plausible dates, so the ID + rate limit are the real guard |

| Home pointer                     | `persons.home_tenant_id`, `home_athlete_id` | internal     | never returned by a lookup                                                                                                                                              |

| Link request purpose (free text) | `link_requests.purpose`                     | pii          | shown to the family verbatim                                                                                                                                            |

| Lookup log                       | `lookup_log`                                | internal     | caller + last 4 characters of the queried id + outcome                                                                                                                  |

| Shared record (read-through)     | none — read at request time                 | pii          | name / DOB / photo ref / sport history from the home academy (people), granted fields only, never stored; every read audited `person_link.shared_read`               |
