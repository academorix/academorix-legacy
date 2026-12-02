# oversight — agent guide

Read `README.md` first. Root `AGENTS.md` rules apply.

## Rules

1. An authority is not a tenant. Every table carries `authority_id` under RLS ENABLE + FORCE on
   `app.authority_id`; every statement runs inside `withAuthority` (authority-context.ts). Never put an
   authority id in `app.tenant_id`, never read a tenant table from here.
2. Exposed endpoints are tagged `authority` and call `authorityCaller()`; the authority and the reach come
   from the session (AuthData), never from a request. A scope or id outside reach answers
   `oversight_not_found`, the same as one that does not exist.
3. The overview and the wall read ONLY `authority_figure_cells` and `authority_figure_runs` (CTO ruling,
   26 Nov): no live join, no other service, counts of academies only, cached 60 s (`figuresCache`, keyed
   by authority and a hash of reach and scope, never a user).
4. The figures job lists authorities under `app.oversight_figures_job` (SELECT-only policies) and does
   each authority's work under `withAuthority`. Never add a write policy for that setting.
5. Logs name an authority id and counts only: never a register row, a figure or a person.
6. An authority action is a line of `authority_audit_lines` (ADR 0065), appended with `appendAuditLine` inside
   the action's own `withAuthority` transaction. Never UPDATE or DELETE a line (corrections are new lines),
   never put a name, a typed reason or free text in a line: catalogue keys `oversight.audit.text.*` with
   code-like parameters, ids and masked references only. Each new key gets en, ar and ru.
7. Default deny (ACA-883): every exposed endpoint is tagged `authority`, listed in `OVERSIGHT_ROUTE_ROLES`
   with the roles it serves (the contract's sections) and starts with `officialFor("<name>")`
   (route-guards.ts). An unlisted route refuses everyone; route-guards.test.ts fails on a gap. A route
   that changes what is recorded about people is instead listed in `OVERSIGHT_ROUTE_PERMISSIONS` with a
   catalogue key and starts with `officialHolding("<name>", "<key>")` (`requirePermission`, the standard
   helper): no role name in its handler. Which authority roles hold a key is @academorix/iam's
   `AUTHORITY_ROLE_PERMISSIONS`; an `oversight.*` key is never held by an academy role (ACA-878).
8. The inspection spine follows presence-rules.ts (CTO decision of 26 Nov, ACA-883): a bound device is read
   or acted on only inside the caller's reach (never wider, never one's own rebind); a visit pack holds at
   most five single-use challenges per offline purpose and is never cached; coordinates are kept 12
   months; an unusable challenge or handshake code answers one code; every handshake refusal is
   provisional until the authority settles it; `silent` is false unless the server's visit is a mystery
   visit, and a silent stamp is audited; a public handshake token is 256 random bits stored only as
   HMAC-SHA256 under a server key.
9. Video and voice-note answers (ACA-878, CTO decision of 26 Nov) stay OFF per authority until an official
   holding `oversight.answers.settings` turns them on; never default them on. Changing the setting needs
   `oversight.answers.settings` (the head of licensing only) and asking for a permit
   `oversight.answers.permit` (the inspector only); CTO rulings 29 Nov: one key per write, neither role
   holds the other's, no academy role can hold either; each write is an audit line with who, when, the before (`detail`) and the after,
   ids and codes only. A recording needs a permit (`permitAnswerRecording`)
   issued after the notice was shown and the people present told; never on a mystery visit (a client
   hint may only refuse); kept 12 months by default and never longer; deleted by the retention job. A
   change of the notice's words bumps `ANSWER_MEDIA_NOTICE_VERSION`. The limits equal the files service's
   `visit_video` / `visit_voice_note` purposes (answer-media.test.ts).
10. Map tiles and telephony (ACA-890, CTO decision of 26 Nov): the authority map's tiles come only through
   this service's tile route (Esri, key added server-side; the cell's self-hosted tiles as the fallback);
   never hand a browser a provider URL, a key or a public tile host. The call desk talks to vendors only
   through the neutral port in telephony.ts (Unifonic first, Twilio second); a vendor is live only once its
   credential is set, the fake only where fakes are allowed. A caller's number is masked at the edge and
   never stored, logged or returned.
11. Inspector device keys (ACA-860, row IN-7): `getInspectorDeviceKey` hands an inspector their own key only
   (the official from the session, nothing to ask for), 32 bytes from `randomBytes`, never derived. Stored
   only sealed under `OversightDeviceKeyEncryptionKey` (read through `readAppSecret`; the dev key only in
   local runs, tests and previews), bound to the authority, the official and the key id. Never log, audit,
   cache or trace a key's value: the route is `sensitive: true` and answers `Cache-Control: no-store`; an
   audit line carries the key id only. One key is answered for 30 days, then the next ask rotates it and the
   old key is handed as `previous` for 14 days after its rotation, then deleted (purge job); never longer.
12. Approvals (ACA-1539, HIGH, flag `oversightApprovals`, off in production): a governed write is held
   with `holdForApproval` inside the domain's own `withAuthority` transaction, after its own checks, and
   answers `pending_approval`; it is applied only by the applier its domain registered, once, when the last
   step approves, in the decision's own transaction (an applier checks first, writes after, and refuses with
   `ApplyRefused`; any other error rolls the decision back). The asker decides no step, no official decides two
   steps of one approval, an approval waits seven days. Every route answers `oversight_not_found` for an
   approval the caller may not see (another authority's, outside reach, not their section), asks the step-up
   before a decision and the flag before everything. Never store or log a key hash, a payload or the words of
   a withdrawal; never return a name (an official is an id and a role). approvals.ts and text-guard.ts are
   copies of the contract package's rules, held to it by approvals.test.ts: change the package and the copy
   together. A new governed action needs its rule in `BUILT_IN_CHAINS`, its method in the migration's CHECK and
   its audit keys in en, ar and ru.

## PII

| Data | Where | Who |
| --- | --- | --- |
| None. Register references, office and area ids, sport keys, licence words, dates and counts of academies (level A and B facts about academies) | `academy_register`, `authority_figure_cells`, `authority_figure_runs` | the authority's officials inside their reach; never a person, a child or a name |
| Audit lines: an official's user id and role, catalogue keys, code-like parameters, register references, masked references | `authority_audit_lines` (append-only, hash-chained) | the authority's chairman (the auditor inside a granted window, not built yet); lines about academies outside the reader's reach are left out; never a name, a child or a typed reason |
| Video and voice answer setting: on / off per kind, retention months, the changing official's user id | `authority_answer_media_settings` | the authority's officials who read it (chairman, head of licensing, inspector, technical director) |
| Recording permits: the inspector's user id and role, the academy's register reference, the visit's and the item's references, the notice version and when it was shown, limits, `retain_until` | `visit_answer_recordings` (deleted at `retain_until`, at most 12 months) | the authority's officials through the service only; no endpoint lists them yet; never a name, a face or a voice (the clip is a `visit_video` / `visit_voice_note` file, private, signed per opening) |
| Inspector device keys (ACA-860): the official's user id, the key id, when it was drawn, rotates and was retired; the key itself AES-256-GCM sealed under `OversightDeviceKeyEncryptionKey` | `inspector_device_keys` (two slots per official; deleted 14 days after its rotation at the latest) | the official it was drawn for, through `getInspectorDeviceKey` only (never another official, never logged, audited or traced by value); audit lines name the key id |
| Approvals (ACA-1539): the official's user id and role (who asked, who decided), the record's reference, the academy's register reference, the words the requester and the approvers wrote (screened for a person), the original call's input (ids and codes), hashes of the official and the Idempotency-Key | `authority_approvals`, `authority_approval_steps` (SELECT, INSERT, UPDATE only; never deleted) | the asker, whoever decided a step, and officials in the record's section and reach whose role fills a step or who hold `viewAccess` (chairman, head of licensing); never a name, a child or a person (the words are refused when they hold one); the payload and the key hashes never leave the service |
| Call desk caller (telephony port, ACA-890): the caller's number masked at the edge (`+971 50 ••• 0047`) and the vendor's opaque call id | in memory only until the call desk is built; never the number as received | the authority's call-centre officials once the desk exists; never logged, never sent to a client unmasked |
