# people — agent notes

- Owner: agent-be-people. Rules live in `@academorix/domain`; do not re-implement them here.
- Every query runs in `withTenant` / `withScope`; tenant and scope come only from AuthData
  (internal sync endpoints take `tenantId` from the calling service, never from a client).
- Access to one athlete goes through `access.ts` (`visibleAthlete`): staff by permission at the
  athlete's scope, everyone else by relationship. A miss is `not_found`, never a hint.
- Children's data: list rows never carry medical notes; document numbers are stored in full and
  returned only masked; custody notes are for staff and coaches only.
- New scoped table → add it to `subscriptions.ts` `SCOPED_TABLES` and `migrations.test.ts`.
- Secrets: none.

## PII

| Table / field                                                              | Class                       | Who reads it                                                                         |
| -------------------------------------------------------------------------- | --------------------------- | ------------------------------------------------------------------------------------ |
| `athletes.first_name`, `last_name`, `date_of_birth`, `gender`, `photo_url` | PII (a child)               | staff with `athletes.view` on the scope; the child's guardians, coaches, the athlete |
| `athletes.medical_notes`                                                   | special category            | staff, the child's guardians, the athlete (never in lists, never coaches)            |
| `guardians.*` (name, email, phone)                                         | PII                         | staff; other guardians of the same child (household)                                 |
| `guardian_links.custody_note`                                              | sensitive                   | staff and coaches                                                                    |
| `guardian_links.consents`, `consent_log`                                   | PII (decisions)             | staff, the child's guardians, coaches (read-only)                                    |
| `athlete_documents.number`                                                 | PII                         | nobody — returned masked (`•••• 1234`)                                               |
| `athlete_documents.*` (type, dates, verification)                          | PII                         | staff, the child's guardians, coaches (read-only)                                    |
| `athlete_status_changes.reason`                                            | PII (safeguarding-relevant) | staff                                                                                |
| `leads.contact`, `leads.child`                                             | PII                         | staff with `leads.manage`                                                            |
| `registrations.child`, `guardian`                                          | PII (a child)               | reviewers; the requesting guardian                                                   |
| `waitlist_entries.child`, `offers.child`, `guardian_name`                  | PII                         | `waitlist.manage` staff; the family                                                  |
| `trial_bookings.child_name`                                                | PII                         | `leads.manage` staff                                                                 |

Retention and erasure of children's records follow the academy's policy (not built yet): archive
keeps history; hard deletion needs the DPO decision.
