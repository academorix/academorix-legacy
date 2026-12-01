# person-registry — the Academorix ID (Global ID)

> **Blocked on the data-residency decision.** Where does the registry live when UAE and KSA
> academies link the same child? The DPIA is pending. `personRegistryEnabled` in
> `services/platform/service-kit/env-config.ts` is `false` in every environment, and every endpoint answers
> `failed_precondition` until it is changed in code. Tests always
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
| `GET /person-registry/overview`          | `person_links.view`; the academy's sent + received links, its own lookup log (hints only) and the caller's lookup allowance     |
| `GET …/link-requests/:id/shared`         | requester academy, sent + approved only; projected to the granted fields (`readShared`); audited `person_link.shared_read`      |
| `GET /person-registry/my-ids`            | the family: their children's (or their own) IDs and the requests they decide                                                    |
| cron `person-registry-link-expiry`       | pending requests lapse after 14 days                                                                                            |

Every step is audited on the actor's tenant chain: `global_person.registered`, `person.looked_up`,
`person_link.requested | decided | ended | shared_read`. The registry holds no shared profile
data: a shared record (and the shared name on a sent link) is read at request time from the home
academy through people's internal `shareable-profile` (an allow-list: name, DOB, photo ref, sport
history — no medical, safeguarding, contact or guardian field) and projected to the granted fields
before it leaves (`views.ts`). Nothing is read across academies before the family approved.

## Generated files

`service.declaration.ts` declares the service (name, middlewares, database, idempotency, audit, gate, the link-expiry cron,
the four generated endpoints). `pnpm academorix gen service platform/identity/person-registry` turns it into
`encore.service.ts`, `db.ts`, `orm.ts`, `cache.ts`, `audit-publish.ts`, `support-recorder.ts`, `cron.ts` and `api.ts`; add
`--check` to verify them (exit 1 if one is stale, missing or edited by hand). These eight files are generated: edit the
declaration, never them. `registerPerson`, `sentLinks`, `decideLinkRequest` and `endLinkRequest` are generated; their handlers
are in `links.ts` and their wire types in `wire.ts`. The lookups and `requestLink` (`registry.ts`), `receivedLinks`, the
overview, the shared record and my-ids (`views.ts`), the internal expiry job and the demo purges are written by hand and listed
under `handWritten`, as are `erasure.ts` and the lookup rate-limit counter (`lookups.ts`).
