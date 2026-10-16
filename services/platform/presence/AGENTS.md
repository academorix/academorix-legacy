# presence — agent notes

- Tenant comes only from AuthData (`tenantCaller()` in the stream handler); a frame never names
  one. Room keys are `<tenant>/<room>`.
- Admission is the owner's read check, called as the Member from inside the stream handler.
  A new Room type needs its owner's internal access endpoint first — never decide read access
  here.
- A Presence Event carries identity, state, room, seq and version only (criterion 3.5);
  `hub.deliver` drops anything `isContentFree` rejects. Never add record fields.
- Presence is advisory; the hard guarantee is the owner's version guard on write.
- No database (cache only), so there is no migration and no RLS table. `isolation.test.ts` is the
  isolation test: the same room and user id in two tenants never share participants, events,
  sweeps or record changes, and it fails if a `migrations/` directory or ORM code appears.
  `wiring.test.ts` drives the two subscription handlers (`materializeFanout`, `forwardRecordChanged`).
- `fanout.ts` holds module singletons (hub, relay) and the two subscriptions; `hub.ts` is
  transport-free and is what the tests drive.

## PII

| Data                                   | Where                                  | Class | Notes                                                                                   |
| -------------------------------------- | -------------------------------------- | ----- | --------------------------------------------------------------------------------------- |
| User id, display name, colour, state   | cache (`presence/p/…`, 30 s TTL); frames | pii   | shown only to Members admitted to the same Room (read permission on the record); never logged |
| Display name of the last editor        | `record_changed` frames (in transit)   | pii   | from studio's `record-changed` event; not stored                                         |
