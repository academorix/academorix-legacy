# person-registry — the Academorix ID (Global ID)

> **Blocked on the data-residency decision.** Where does the registry live when UAE and KSA
> academies link the same child? The DPIA is pending. `PERSON_REGISTRY_ENABLED` defaults to
> `false`, and every endpoint answers `failed_precondition` until a human enables it. Tests always
> run with it enabled.

This is a platform service with **its own database and no tenant RLS**. Nothing here belongs to a
tenant; access is enforced in code. The registry holds only the ID (`per_XXXXXXXXXXXX`), a DOB
hash and the home tenant / athlete pointer.

| Endpoint                                 | Rule                                                                                                                            |
| ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| `POST /person-registry/persons`          | home academy (`athletes.edit`) issues an ID; idempotent per athlete                                                             |
| `POST /person-registry/lookup`           | `person_links.request`; ID **and** DOB; answers `{found}` only; 10 / hour per caller (cache); logged with the last 4 characters |
| `POST /person-registry/link-requests`    | allowlisted fields only (never medical / safeguarding); a miss is `not_found`, like a lookup miss                               |
| `GET …/link-requests/sent`, `…/received` | requester side / the family's inbox at the home academy                                                                         |
| `POST …/link-requests/:id/decide`        | only the child's guardian (or the adult athlete) at the home academy — never staff on their behalf; approves a subset           |
| `POST …/link-requests/:id/end`           | family revokes, or the requester withdraws / ends                                                                               |
| cron `person-registry-link-expiry`       | pending requests lapse after 14 days                                                                                            |

Every step is audited on the actor's tenant chain: `global_person.registered`, `person.looked_up`,
`person_link.requested | decided | ended`. The registry holds no shared profile data. Reading a
shared record (projecting the granted fields from the home academy) is the next step, after the
residency decision.
