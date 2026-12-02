# live (`services/platform/live`)

Live tables: every console list refreshes when its data changes, without per-table work. An
owner publishes `record-changed` v1 (ids only) after a write commits; live forwards it to the
connected clients allowed to hear about it; the client maps the resource to its react-query key
prefixes and invalidates them (`useLiveInvalidation`, `@academorix/api/react`). The refetch goes
through the owner's API and its read checks — live never carries record data.

| Endpoint  | Kind                    | Path            | Notes                                                       |
| --------- | ----------------------- | --------------- | ----------------------------------------------------------- |
| `changes` | `api.streamOut` (WS)    | `/live/changes` | `auth: true`; frames `hello`, `change`, `ping` (`filter.ts`) |

**Event.** `record-changed` v1 (`events.ts`): `{ version, tenantId, scopePath, resource, id,
op: create | update | delete | archive, at }`. Tenant from the publisher's AuthData, scope path
from the stored row (the tenant root for tenant-wide records like seasons).

**Filter** (`filter.ts`, tested in `live.test.ts`). A notice reaches a connection only when its
`tenantId` is the connection's AuthData tenant **and** its `scopePath` sits at or below one of
the connection's active **staff-role** grant paths (`staffPaths`, `isWithin`, label-aware) —
family grants (guardian, athlete) hear nothing. Empty grants hear nothing. The frame
sent drops the tenant and the path. A connection lives at most 30 minutes, so grant changes are
picked up on the reconnect.

**Fan-out.** presence's relay (`lib/realtime/relay.ts`): the `live-record-changed`
subscription (one instance per message) `INCR`s the tenant's sequence (`live/seq/:tenant`),
delivers locally and writes the shared-cache log (`live/log/:tenant/:seq`, 60 s); every
instance holding a connection for the tenant tails it every 100 ms. No second topic: the
subscription is already the durable hop. A lost sequence key is recovered on the next connect
(`RoomRelay.rewind`).

**Why not inside presence.** Presence admits per record through the owner's read check and
keeps participant state; live is a tenant-wide feed admitted by granted paths, with no state.
Putting it in presence would break presence's "admission is the owner's read check" rule.

## Member-targeted notices (the inbox, a payer's invoices)

Scope-filtered notices only reach staff (families hold no staff grant path), so a notice about one
member's own data carries `userId`. `memberChange(tenantId, userId, resource, id, op)`
(`lib/realtime/changes.ts`) builds it; `visibleTo` delivers it to that user's own connections in that
tenant and to nobody else, owners included, and ignores `scopePath` (a `member` placeholder). The
frame is still `resource`, `id`, `op`, `at`: no user, no tenant, no content. The client refetches.

| Resource        | Published by                                                    | Reaches              | Refreshes (query-key prefixes)  |
| --------------- | --------------------------------------------------------------- | -------------------- | ------------------------------- |
| `notification`  | `notifications/core.ts` `deliverIntent` (create); `markNotifications` (update) | the recipient only   | `["notifications"]` (inbox, counts / badge, preferences) |
| `payer_invoice` | `commerce/outbox.ts` on every `invoice-changed`                 | the invoice's payer  | `["commerce"]`, `["family"]`    |
| `background_job` | `notifications/jobs.ts` on a job's start, progress, finish, resume and retry (V2) | the job's starter only | `["notifications", "jobs"]` (jobs centre, the bell's Running group) |

## Match Day channels

Competition announces a `match` notice per channel touched by a batch of the match log:
`family` (kickoff, goals, period ends, full time) reaches the team's staff and families;
`staff` (substitutions, cards, notes, shots) staff only; `medical` (an injury flag) staff, and is
the only match notice a medical-only connection hears. Families never hear the staff or medical
channel, not even as an id. Published only while `match.live` is on.

## The client map: record type to query keys (one place)

`LIVE_RESOURCE_KEYS` in `packages/academorix/api/src/core/react/live.tsx` is the only map from a resource
key to the TanStack Query key prefixes it refreshes; console and mobile both mount
`useLiveInvalidation(tenantId)` (`apps/academorix/console/src/components/tenancy/tenancy.tsx`, `apps/academorix/mobile/src/components/tenancy/tenancy.tsx`).
An unmapped resource is ignored. Every resource a service publishes today (46) is mapped; add the
publisher and the map line together.

**Bursts.** `createInvalidationBatcher` coalesces: the changed resources are collected into a set,
mapped to their distinct key prefixes, and flushed once after 400 ms of quiet, never later than 2 s
after the first change of a burst. An import of 400 rows (400 `athlete` notices) therefore causes one
`invalidateQueries` per key prefix, and react-query refetches only the queries on screen. A
reconnect invalidates everything the map knows (`addAll`), so a gap never leaves a table stale.

## Joining (one line per write path)

After the write commits, next to the audit publish:

```ts
import { announce, recordChange } from "../lib/realtime/changes";
import { recordChanged } from "../live/events";

await announce(recordChanged.publish(recordChange(a.tenantID, row.scopePath, "invoice", row.id, "update")));
```

- `announce` swallows a failed publish (logged): the write already committed, and a missed
  notice only means the table refreshes on its next fetch.
- Pick the resource key, then map it on the client: add `invoice: [["admin", "invoices"], …]` to
  `LIVE_RESOURCE_KEYS` in `packages/academorix/api/src/core/react/live.tsx`. An unmapped resource is ignored.
- Only ids: never a name, amount or status in the message.

**Pilot publishers.** tenancy — `tree.ts` `publishScope` (every scope node: `scope`, or `team`
for team nodes), `createSeason` / `updateSeasonStatus` (`season`), `upsertTeam` (`team`);
people — `afterCreate`, `updateAthlete`, `afterStatus` (`athlete`; archive → `archive`);
scheduling — `publishSessionChanges` (`event`; created → `create`, moved / cancelled → `update`).

**Row 15.26 publishers.**

| Service    | Write path                                                               | Resource              |
| ---------- | ------------------------------------------------------------------------ | --------------------- |
| tenancy    | `setSportEnabled`, `setSportTerminology`, `setSportAttributes`           | `sport` (sport key)   |
| tenancy    | `upsertRegistrationWindow` / `upsertAgeRule` (new → `create`)            | `registration_window` / `age_rule` |
| tenancy    | `saveBranchNotes`                                                        | `scope`               |
| tenancy    | `updateStaff`, `setStaffPhoto`                                           | `staff`               |
| people     | guardian link save / remove, `setConsents`, `setGuardianPreferences`     | `athlete`             |
| people     | `publishTransferChanged` (request → `create`, decision / complete → `update`) | `transfer`       |
| scheduling | `publishPrivate` (booked → `create`), request, propose, withdraw         | `private_booking`     |
| scheduling | `savePrivateCoach`                                                       | `private_coach`       |
| attendance | register saves, marks, locks, credential check-ins                       | `attendance`          |
| tenancy    | `saveTenantTheme` (tenant root)                                          | `theme`               |
| tenancy    | `saveBillingRegion` (new → `create`)                                     | `region`              |
| people     | document add / edit / verify / reject / archive / replace / delete       | `athlete`             |
| people     | family invite sent, accepted, declined, resent, revoked, email changed, on paper | `family_invite` |
| people     | guardian link suspend / reactivate, internal `linkAthleteLogin`          | `athlete`             |
| people     | `updateRosterEntry`; card mirror (`people-card-mirror`)                  | `enrollment`          |
| people     | medical clearance mirror (only when the clearance changed)               | `athlete`             |
| scheduling | internal `syncRoster`                                                    | `team`                |
| scheduling | internal `setSessionStudio` (plan / lineup attach)                       | `event`               |

Tenant-wide records (sports, season rules, staff) publish at the tenant root path. A replay
(answered from the idempotency store), a no-op or a refused write publishes nothing.
