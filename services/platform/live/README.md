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
  `LIVE_RESOURCE_KEYS` in `packages/academorix/api/src/react/live.tsx`. An unmapped resource is ignored.
- Only ids: never a name, amount or status in the message.

**Pilot publishers.** tenancy — `tree.ts` `publishScope` (every scope node: `scope`, or `team`
for team nodes), `createSeason` / `updateSeasonStatus` (`season`), `upsertTeam` (`team`);
people — `afterCreate`, `updateAthlete`, `afterStatus` (`athlete`; archive → `archive`);
scheduling — `publishSessionChanges` (`event`; created → `create`, moved / cancelled → `update`).

**Publishers by service** (every write path an app table lists announces; ids only).

| Service | Resource (`op`) | Written by |
| --- | --- | --- |
| tenancy | `scope` / `team` (create, update, archive) | `publishScope` (every node write); `saveBranchNotes` (`scope`); `upsertTeam` (`team`) |
| tenancy | `season`, `registration_window`, `age_rule` | `createSeason`, `updateSeasonStatus`, `upsertRegistrationWindow`, `upsertAgeRule` |
| tenancy | `sport`, `staff`, `region`, `tenant` | `setSportEnabled` / `setSportTerminology` (sport key), `updateStaff` / `setStaffPhoto`, `saveBillingRegion`, `saveTenantTheme` |
| people | `athlete` (create, update, archive) | create / update / status (single, bulk, archive), guardian links (add, remove, suspend, reactivate), consents, preferences, family invites (accept, decline, resend, revoke, change email, paper), documents, login link, medical-clearance mirror |
| people | `enrollment`, `transfer` | `publishEnrollment` (started / ended), roster entry edits, development-card mirror; `publishTransferChanged` (requested → `create`, decisions → `update`) |
| scheduling | `event` (create, update) | `publishSessionChanges` (create, move, cancel, series edits, fixtures), RSVP answered, plan / lineup attached |
| scheduling | `team`, `private_booking`, `private_coach` | roster sync, private-session book / cancel, coach availability + rate |
| attendance | `attendance` (update) | `saveAttendance`, `markAthlete`, `lockAttendance` |

Idempotent replays and refused writes publish nothing. The client map is `LIVE_RESOURCE_KEYS`
(`packages/academorix/api/src/react/live.tsx`); each service's `live-publish.test.ts` spies on
the topic and checks the notice carries ids and a scope path, never a name or value.
