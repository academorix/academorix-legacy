# presence (`services/platform/presence`)

Spec 047 Phase 1: who is viewing or editing a record. One authenticated `streamInOut` per
client; Rooms per record; Participant state in the shared cache; fan-out across instances.
No database — presence is ephemeral.

| Endpoint   | Kind                      | Path        | Notes                                                                 |
| ---------- | ------------------------- | ----------- | --------------------------------------------------------------------- |
| `presence` | `api.streamInOut` (WS)    | `/presence` | `auth: true`; frames in `@academorix/collaboration` (`protocol.ts`)   |

**Frames.** In: `join` / `leave` a Room (`<type>:<publicId>`), `state` (`viewing` |
`editing`), `heartbeat` (every 10 s). Out: `hello`, `snapshot` (at the join's seq; first five
plus `total` over 50 participants), `joined` / `left` / `state`, `record_changed` (version +
display name), `degraded` (`partial`), `error` (`not_found` | `rate_limited` | `unavailable`).
No record content ever travels (checked by `isContentFree` before sending). In a thread Room,
`editing` means the participant is typing a message (no text is sent).

**Admission.** The tenant is AuthData's; a Room key is `<tenant>/<room>`, so two tenants never
share a Room. Read permission is the owner's: `board` / `plan` / `lineup` → studio's internal
`studioRecordAccess`; `thread` → messaging's `threadAccess` (member only; DSL oversight is not
readable). Every other record type answers `not_found` until its owner adds an
access check (and a version guard).

**State.** `presence/p/:tenant/:room/:user` (participant, 30 s TTL, refreshed by heartbeats),
`presence/r/:tenant/:room` (member set, 60 s), `presence/seq/:room` + `presence/log/:room/:seq`
(the relay). A sweeper (10 s) removes members whose key lapsed and publishes `left`; the
instance whose `SREM` succeeds reports it, so a leave is announced once.

**Fan-out** (`lib/realtime/relay.ts`). An Encore subscription is a competing consumer — one
instance gets each message — so the topic `presence-fanout` is the durable hop and the shared
cache is the broadcast: publish → `INCR` the Room Sequence, deliver locally, publish; the
subscription writes the event to the room log; every instance holding sockets for the Room
tails it (100 ms) and delivers in seq order (gaps skipped after 1.5 s). Publish failure =
local delivery + `degraded: partial` (3.4).

**Rules.** State changes: ≤ 10/s pass, then the latest once per second, > 100/s
`rate_limited` (3.6). ≤ 50 frames/s per connection. `studio-record-changed` (studio's topic)
becomes `record_changed` in the record's Room (2.6).

Tests: `presence.test.ts` drives two hubs (two instances) over the real cache.
