# live — agent notes

- Tenant and grants come only from AuthData (`tenantCaller()` in the stream handler). The
  client sends nothing; never add a tenant, scope or filter parameter to `/live/changes`.
- `record-changed` v1 carries ids only. Never add a name, amount, status or any record field —
  the client refetches through the owner's API, which applies the real read checks.
- The access rule is `visibleTo` in `filter.ts` (same tenant + scope inside a granted path),
  over the paths of the caller's **staff-role** grants only (`staffPaths`): a family grant
  (guardian, athlete) never turns into a feed of other children's record ids.
  Families get a second, narrower rule (row 2.63): only `FAMILY_RESOURCES` (`event`, `fixture`,
  `match`, `standing`) inside the team paths their athletes are rostered on, resolved once at
  connect from `people.familyTeamPaths()`. Never widen that allow-list to athlete, attendance,
  invoice or document notices. Change either rule only with a test in `live.test.ts`.
- Publishers import only the `recordChanged` Topic from `events.ts` and wrap the publish in
  `announce()` (`lib/realtime/changes.ts`) so a failed notice never fails a committed write.
- `fanout.ts` holds module singletons (hub, relay) and the subscription; `hub.ts` and
  `filter.ts` are Encore-free and are what the tests drive.

- Match Day channels (plan ai-full-scope §16): a `match` notice may carry `audience`
  (`family` scoreboard / `staff` events / `medical` injury flags). `visibleTo` keeps the family
  channel only for families, and a medical-only connection (`medicalOnly`) hears injury flags
  only. The audience never leaves in a frame.

## PII

| Data                                   | Where                                        | Class    | Notes                                                                  |
| -------------------------------------- | -------------------------------------------- | -------- | ---------------------------------------------------------------------- |
| Record public ids, resource, op, time  | cache (`live/log/…`, 60 s TTL); frames       | internal | ids only; sent only to the tenant's members granted on the record's scope |
| Scope path                             | cache (`live/log/…`, 60 s TTL)               | internal | used for the filter; never sent to a client                            |
| Match channel (`audience`)             | cache (`live/log/…`, 60 s TTL)               | internal | family / staff / medical; used for the filter; never sent to a client  |

No personal data: no names, contact details or record content are published, stored or sent.
