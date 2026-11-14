# presence — agent notes

- Tenant comes only from AuthData (`tenantCaller()` in the stream handler); a frame never names
  one. Room keys are `<tenant>/<room>`.
- Admission is the owner's read check, called as the Member from inside the stream handler.
  A new Room type needs its owner's internal access endpoint first — never decide read access
  here.
- A joined Room of a `READMIT_TYPES` type (the Website editor's `site` Room today) is re-admitted
  on the member's own heartbeat once a minute (`READMIT_MS`): a refusal (or a failing owner check)
  leaves the Room with `not_found`. Other types keep their join-time admission; adding one there
  adds a call per member per minute to its owner. Never move this to a
  shared timer: the owner's check must run in the member's call context. A long-lived stream's
  AuthData is from connect time, so an owner that must see grant changes re-reads them from iam
  (marketing's `siteRecordAccess` does).
- A Presence Event carries identity, state, room, seq and version only (criterion 3.5);
  `hub.deliver` drops anything `isContentFree` rejects. Never add record fields.
- Presence is advisory; the hard guarantee is the owner's version guard on write.
- Academorix AI on Live Boards (ADR 0039): `{ t: "agent", room, state: working | idle | off }`
  shows the Member's own AI ("Academorix AI for <name>", `ParticipantWire.agent: true`) in a
  board Room the connection already joined — refused (`not_found`) before the join, on any other
  Room type and while `ai.studio.liveParticipant` is off (read once per connection, as the
  Member). It lives under its own cache key `<userId>.ai` next to the Member's (same 30 s TTL,
  refreshed by the Member's heartbeats) and leaves with the Member, the socket or `off` (Stop).
  `isContentFree` allow-lists `agent`; nothing about a draft ever rides on presence.
- `fanout.ts` holds module singletons (hub, relay) and the two subscriptions; `hub.ts` is
  transport-free and is what the tests drive.

## PII

| Data                                   | Where                                  | Class | Notes                                                                                   |
| -------------------------------------- | -------------------------------------- | ----- | --------------------------------------------------------------------------------------- |
| User id, display name, colour, state   | cache (`presence/p/…`, 30 s TTL); frames | pii   | shown only to Members admitted to the same Room (read permission on the record); never logged |
| AI participant (the Member's id + name, `agent: true`, working / idle) | cache (`presence/p/…` under `<userId>.ai`, 30 s TTL); frames | pii | same audience as the Member's own entry; no draft content; gone with the Member, the socket or Stop |
| Display name of the last editor        | `record_changed` frames (in transit)   | pii   | from studio's `record-changed` event; not stored                                         |
