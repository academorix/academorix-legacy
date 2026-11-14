# people — agent notes

- Owner: agent-be-people. Rules live in `@academorix/domain`; do not re-implement them here.
- Every query runs in `withTenant` / `withScope`; tenant and scope come only from AuthData
  (internal sync endpoints take `tenantId` from the calling service, never from a client).
- Access to one athlete goes through `access.ts` (`visibleAthlete`): staff by permission at the
  athlete's scope, everyone else by relationship. A miss is `not_found`, never a hint.
- Children's data: list rows never carry medical notes; document numbers are stored in full and
  returned only masked; custody notes are for staff and coaches only.
- `shareable.ts` (`/internal/people/shareable-profile`) is the ONE cross-tenant read: the home
  academy's shareable view of an athlete (name, DOB, photo ref, sport history — an allow-list,
  nothing medical / safeguarding / contact). Only person-registry calls it, after checking an
  approved family link, and projects it to the granted fields. Never widen it or call it elsewhere.
- New scoped table → add it to `subscriptions.ts` `SCOPED_TABLES` and `migrations.test.ts`.
- Secrets: none.

## PII

| Table / field                                                              | Class                       | Who reads it                                                                         |
| -------------------------------------------------------------------------- | --------------------------- | ------------------------------------------------------------------------------------ |
| `athletes.first_name`, `last_name`, `date_of_birth`, `gender`, `photo_url` | PII (a child)               | staff with `athletes.view` on the scope; the child's guardians, coaches, the athlete |
| `athletes.medical_notes`                                                   | special category            | staff, the child's guardians, the athlete (never in lists, never coaches)            |
| `athletes.avatar` (character avatar: preset ids)                          | internal (a preference)     | everyone who may see the athlete; written only by the child's guardians and the athlete (`PATCH /people/athletes/:id/avatar`, allow-listed); audit names the field, never the values |
| `guardians.*` (name, email, phone)                                         | PII                         | staff; other guardians of the same child (household)                                 |
| `guardian_links.custody_note`                                              | sensitive                   | staff and coaches                                                                    |
| `guardian_links.consents`, `consent_log`                                   | PII (decisions)             | staff, the child's guardians, coaches (read-only)                                    |
| `athlete_documents.number`                                                 | PII                         | nobody — returned masked (`•••• 1234`)                                               |
| `athlete_documents.*` (type, dates, verification)                          | PII                         | staff, the child's guardians, coaches (read-only)                                    |
| `athlete_status_changes.reason`                                            | PII (safeguarding-relevant) | staff                                                                                |
| `guest_visits.*` (consent version, photo / medical / terms flags, visit end)          | PII (decisions)             | staff with `athletes.create` registered it; scheduling / commerce read only "is a guest until <day>"; the child's name stays in `athletes` |
| `leads.contact`, `leads.child`                                             | PII                         | staff with `leads.manage`                                                            |
| `registrations.child`, `guardian`                                          | PII (a child)               | reviewers; the requesting guardian                                                   |
| `waitlist_entries.child`, `offers.child`, `guardian_name`                  | PII                         | `waitlist.manage` staff; the family                                                  |
| `trial_bookings.child_name`                                                | PII                         | `leads.manage` staff                                                                 |
| `trial_candidates.child` (name, date of birth, gender)                     | PII (a child)               | `leads.manage` staff; the team's coaches (Teams › Trials)                            |
| `trial_candidates.guardian` (name, email, phone)                           | PII                         | `leads.manage` staff only — a coach gets `guardian: null`                            |
| `trial_candidates.video_consent` (granted, guardian / trialist, who recorded it, when, text version) | PII (a decision)              | `leads.manage` staff and the team's coaches see the state; `leads.manage` / `registrations.review` record it (video.trialDay) after showing consent text B10 (`docs/policies/ai-consent-texts.md`), and a grant must name its current version (`trial-video-v1`, else failed_precondition); a refusal publishes `trial-video-consent-changed` and video-analysis deletes the trialist's clips and stats |

Retention and erasure of children's records follow the academy's policy (not built yet): archive
keeps history; hard deletion needs the DPO decision.

RLS bypass: application code never sets `app.bypass_rls`. The single exception is the SQL function
`athletes_owing_facts_tenants()` (migration 18, used by the `people-facts-sweep` cron): it sets the
bypass transaction-local, returns tenant ids only (no athlete data), and turns it off before it
returns; the sweep then visits each tenant under its own RLS context.
