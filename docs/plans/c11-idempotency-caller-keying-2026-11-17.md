# C-11: idempotent answers keyed without the caller, survey and fix plan (2026-11-17)

Status: survey and proposed fix, plan only. Nothing here is implemented; no code was changed.
Source: ISSUE-REGISTER C-11, "services/lib/idempotency.ts: cached answers are keyed by academy,
operation and key, not by the caller: a platform-wide check is needed (found through staff photos)."

Line numbers are from branch `claude/platform-foundations-c7c5a4` at commit `92a50606e`.

**Groups (a) and (b) below are HIGH RISK: they are the answers that would leak one member's data or
link to another if caller keying were ever missing or regressed. The fix proposed in section 4 is
small, but it touches the helper every write goes through, so it needs the owner's yes and a
reviewer who reads the diff.**

## 1. Summary: the register entry is mostly already closed

The risk as written (two users in one academy sending the same Idempotency-Key for the same
operation get each other's cached answer) was real until C-37. C-37 (commit `7433f7aab`, 15 Nov,
"the key is per caller; authorise before the helper; upload links signed after a replay") already
did the platform-wide change this entry asks for:

- `idempotent()` in `services/lib/idempotency.ts` now requires `scope.actor` and throws if it is
  empty. The cache key field is `sha256(actor NUL clientKey)`, so the keyspace pattern
  (`<service>/idem/:tenant/:op/:key`) is unchanged and callers never see the hash.
- The stored record carries a hash of its actor and a replay only returns a record whose actor
  matches; a record from before C-37 (no actor, key = raw client key) can never match.
- The in-process LRU copy uses the same hashed key, so the 24 h local copy is per caller too.
- `idempotencyActor(a)` separates the member (`usr_x`), an API key (`usr_x~api_key`) and a support
  Impersonation Session (`usr_x~support:ims_y`).
- The kit generator (`tools/scripts/lib/gen-service/emit.mjs:369-371`) emits
  `{ tenant: a.tenantID, actor: idempotencyActor(a), op, key: req.idempotencyKey }`, so every
  generated endpoint is per caller by construction (the expected fixtures under
  `tools/scripts/lib/gen-service/fixtures/expected` show it; the to-declaration codemod keeps it).
- Staff photos (the finding that started this, C-09.H3, commit `8242ed919`) additionally put the
  user in the op (`submitMyStaffPhoto:${a.userID}`) and build the link after the helper.
- Tests already in `services/lib/idempotency.test.ts`: two members with the same key never see each
  other's answer (line 52), the second member's own check still refuses them (69), the same member
  replays without running twice (80), an actor-less system call still replays (91), a pre-actor
  record never matches (102), distinct actors for member / API key / support session (126).

So the remaining work is not "add the caller", it is: close the two real gaps the survey found
(section 3), stop caching bearer links in the stored body (group b), and add a guard so a new call
cannot drop the actor (section 5).

## 2. Survey: every call of idempotent() in services/

Method: a read-only scan of `services/**/*.ts` (not `*.test.ts`) for `idempotent(` and the
`once(` helper of the video-analysis service, with the scope object read for `actor`. Then
`node tools/scripts/idem-sweep.mjs` (read-only; `--count` prints the number; it lists sites whose
callback still authorises inside it, C-37 rule 1) was run and intersected with the groups.

Counts:

| What | Count |
| --- | --- |
| text matches of `idempotent(` or `once(` | 508 |
| not a call: a comment in `services/academy/attendance/service.declaration.ts:13` | 1 |
| not a site: the four `once` wrappers in video-analysis (`api.ts:98`, `highlights-api.ts:45`, `skills-api.ts:74`, `trial-day-api.ts:59`), their 25 `once(` calls are counted instead | 4 |
| **call sites** | **503** |
| passing `idempotencyActor(a)` directly | 441 |
| through the `once` wrapper, which passes `idempotencyActor(a)` | 25 |
| through community `idemScope(a, op, key)` (`comms/community/cache.ts:27-31`: actor and `op:userId`) | 13 |
| operator realm, `actor: o.userId` (platform/website, 20 sites, Ops operators, no tenant) | 20 |
| `actor: "-"` (public or system, nobody signed in) | 3 |
| **no actor at all** | **1** (`platform/support/ops-platform.ts:213`, section 3) |

So 502 of 503 sites pass a caller; 3 of those pass the deliberate no-caller value `"-"`.

Sites that still authorise inside the callback (idem-sweep, heuristic, C-37 rule 1): **219**
(register said 225 on 15 Nov). Per group below.

| Group | Sites | HIGH RISK | idem-sweep sites in it |
| --- | --- | --- | --- |
| (a) per-user answers | 74 | YES | 40 |
| (b) answers carrying signed links, tokens or secrets | 21 (9 already safe, 12 still cache the link) | YES | 5 |
| (c) academy-wide answers | 404 | no (low) | 174 |
| (d) sites with a no-caller or missing actor | 4 | see section 3 | 0 |

The grouping is by what the endpoint answers (read from the response type and the endpoint's name),
not generated by a rule that can be re-run, so treat it as a survey and check each line when it is
touched.

## 3. Two real gaps found

1. **`services/platform/support/ops-platform.ts:213` (`inviteOperator`) passes no actor.** The scope
   is `{ tenant: null, op: `inviteOperator:${a.userID}`, key }`. `idempotent()` throws
   `scope.actor is required` for it (a plain `Error`, so the endpoint answers 500 on every call),
   and the type `scope: { …; actor: string; … }` should also fail the typecheck. Cause: the code was
   written in the passwordless-Ops work (`3d480f40e`, set aside 14 Nov), C-37 landed 15 Nov, and the
   branch merged on 16 Nov (`0ec9e7baa`) without the actor. `ops-auth.test.ts:483` exercises it.
   Fix: add `actor: idempotencyActor(a)` (the operator's own `a.userID` is already in the op). Not
   fixed here (read-only task). Run `pnpm --filter @academorix/backend typecheck` at the end to see
   whether the typecheck already reports it.
2. **`actor: "-"` on three public calls** (`academy/people/crm/registrations.ts:503`
   `submitPublicRegistration`; `platform/tenancy/demo-ops.ts:255` and `:278` seed/reset, guarded by
   `X-Seed-Key`). Two anonymous callers who send the same key for the same academy and op share
   an answer. The client key is 8 to 128 characters and chosen by the caller, so a collision needs
   the other caller to guess it: low. For the public registration, the stored answer should be only a
   receipt (an id and a status), never the submitter's data; verify when the site is touched. The
   demo calls answer an enqueue. No change proposed beyond the guard in section 5, which keeps
   `"-"` allowed only through a named constant.

Also noted, not part of this item: `comms/messaging/whatsapp-inbound.ts:29,101` uses the same
keyspace type directly for webhook de-duplication of provider message ids (not a caller write, no
caller exists): fine.

## 4. Proposed fix

The one the register asks for ("make the actor part of the keyspace for every call") **is in place**
(section 1). The proposal for what is left:

1. **Fix `ops-platform.ts:213`** (section 3, gap 1): one line.
2. **Make a missing or invented actor impossible by type.** In `services/lib/idempotency.ts` export a
   branded `IdempotencyActor` string, returned only by `idempotencyActor(a)` and by one named
   `SYSTEM_ACTOR` (the value `"-"`) with a comment saying when it is allowed. `scope.actor` takes that
   type, not `string`. The 20 operator sites (`actor: o.userId`) become `idempotencyActor(o)` or a
   second named helper `operatorActor(o)`; the 3 public sites use `SYSTEM_ACTOR`. The value on the
   wire does not change, so no cached record changes.
3. **Stop caching bearer links** (group b, 12 sites below): return a stable outcome from the callback
   (ids, status) and build the link after the helper, as staff photos, the three video uploads, the
   files upload, the connector grant, `enterGrant` and the webhook secrets already do (C-37 rule 3).
   Where the link is a one-time secret that cannot be rebuilt (a share-link token, a calendar-feed
   token, a pass token), follow `createConnectorGrant`: store only the non-secret outcome, hand the
   secret back from the call that ran, and answer a replay with a coded error that tells the person
   to create a new one (`…_already_shown`); the client needs a matching message (the register notes
   this gap for the connector today).
4. **Finish C-37 rule 1 only for groups (a) and (b)**: move the authorisation in front of the helper
   for the 45 sweep sites in those groups. The other 174 low-risk sites can follow the existing
   sweep and are not part of this item.

### Rollout (no migration)

The store is the cache with a 24 h expiry; nothing durable is involved. Step 2 and 4 change no key
bytes, so nothing is invalidated. Step 3 changes the shape of some stored bodies; a record written
by the old code and read by the new code can hold a link the new code no longer expects, so read
the stored body defensively (ignore `url`/`token` fields in a stored record) or ship step 3
with a version in the op name for those 12 endpoints (`createShareLink.v2`), which costs one
duplicate-write window of at most 24 h only for a client that retries across the deploy. No
migration, no cache flush, deploy in one release per service.

## 5. Tests that would prove it

1. **Guard (new, `services/lib/idempotency-callers.test.ts`)**: walk `services/` as the idem-sweep
   script does and fail if an `idempotent(` scope has no `actor`, or has a string literal other than
   through `SYSTEM_ACTOR`. This is the test that would have caught `ops-platform.ts:213` on 16 Nov.
   The type change in step 2 makes it a typecheck error as well.
2. **`ops-auth.test.ts`**: the invite test already runs the endpoint; it should assert a replay with the
   same key by the same operator answers the same result and a different operator does not get it.
3. **Cross-caller, per group (a) endpoint family** (one test per family, not per site): two members of
   one academy send the same Idempotency-Key for the same operation; each gets their own answer and
   the second write runs. Families: community, messaging, notifications, identity (profile, avatar,
   appearance, export, deletion), scheduling bookings and waitlists, family invites, guardian
   consents, assistant threads and stories, tickets, medical card, development goals.
4. **Link (b), per endpoint**: after the call, read the stored record from the keyspace and assert the
   body contains no `token`, `url` or secret string (use a `sentinel-link-<hex>-never-printed`
   value); a replay by the same caller answers without the secret (or with a fresh link); a replay
   by another caller answers their own.
5. **Existing lib tests stay as they are** and cover the keyspace itself (section 1).

Run at the end of the workflow only: `pnpm --filter @academorix/backend typecheck` and
`pnpm --filter @academorix/backend test -- idempotency` plus the touched services.

## 6. Risk

| Change | Risk | Why |
| --- | --- | --- |
| 1. `ops-platform.ts:213` actor | low | one line; the endpoint is broken today |
| 2. branded actor type | low | type-only, same values on the wire; touches about 25 lines |
| 3. stop caching links (b) | **HIGH** | changes what a replay answers for payments and secrets; a client that retries after a lost response must still get the link or a clear message |
| 4. authorise before the helper, groups a and b | medium | changes the order of checks on 45 write paths; a test per family |
| Doing nothing | medium | the cross-user leak is closed; what stays open is a same-caller replay of a stored link for 24 h and a withdrawn right re-read for 24 h (C-37 rule 1) |

## 7. The groups, with file:line

Format: `file`: lines of the `idempotent(` / `once(` call. All lines are under `services/`.

### (a) Per-user answers, 74 sites. HIGH RISK

The answer is about the caller (their profile, bookings, notifications, consents, drafts, messages,
threads). A shared cache would return one member's answer to another. Today the key is per caller
(all 74 pass an actor), so the leak is closed; the group is HIGH RISK because it is the one a missing
or wrong actor would hurt most.

- `academy/facilities/bookings.ts`: 415, 462
- `academy/people/crm/waitlist.ts`: 220, 703
- `academy/people/guardians.ts`: 328, 417
- `academy/people/invites.ts`: 569, 738
- `academy/scheduling/api.ts`: 983
- `academy/scheduling/bookings.ts`: 375, 712
- `academy/scheduling/private-sessions.ts`: 806, 950, 1151
- `academy/scheduling/waitlist.ts`: 283, 370
- `care/documents/signatures.ts`: 223, 344
- `care/medical/api.ts`: 569
- `care/medical/card-prompt.ts`: 116
- `coaching/development/api-goals.ts`: 372, 546, 655, 773
- `coaching/video-analysis/skills-api.ts`: 330, 435, 521
- `comms/community/api-external.ts`: 333
- `comms/community/api-live.ts`: 354
- `comms/community/api-moderation.ts`: 134, 620
- `comms/community/api-posts.ts`: 469, 680, 877
- `comms/community/api-social.ts`: 93, 238, 292, 376, 443, 484
- `comms/marketing/api-consent.ts`: 249
- `comms/messaging/api.ts`: 1237, 1488, 1665, 1704, 1816, 1930, 1994, 2064
- `insights/assistant/api.ts`: 73
- `insights/assistant/drafts.ts`: 140
- `insights/assistant/match-reports.ts`: 157, 402
- `insights/assistant/run.ts`: 152
- `insights/assistant/stories/api.ts`: 305, 479, 569, 591
- `insights/assistant/threads.ts`: 482, 513
- `platform/identity/account-deletion.ts`: 40
- `platform/identity/api.ts`: 154
- `platform/identity/appearance.ts`: 110
- `platform/identity/data-export.ts`: 138
- `platform/identity/profile.ts`: 68, 138
- `platform/identity/security.ts`: 374
- `platform/identity/step-up.ts`: 70
- `platform/notifications/api.ts`: 136, 162, 202, 239
- `platform/support/help.ts`: 107
- `platform/support/tickets.ts`: 230

### (b) Answers carrying signed links, tokens or secrets, 21 sites. HIGH RISK

**(b1) Already safe, 9 sites**: the link or secret is built after the helper, or never stored.
- `coaching/video-analysis/api.ts:203` requestMatchUpload
- `coaching/video-analysis/skills-api.ts:395` requestSkillUpload
- `coaching/video-analysis/trial-day-api.ts:95` requestTrialVideoUpload
- `insights/assistant/connectors.ts:173` createConnectorGrant
- `platform/files/api.ts:369` requestUpload
- `platform/support/operator.ts:543` enterGrant
- `platform/tenancy/staff-photos.ts:630` submitMyStaffPhoto
- `platform/webhooks/signing.ts:36` createEndpoint
- `platform/webhooks/signing.ts:98` rotateSecret

**(b2) Still cache the bearer link or token in the stored body, 12 sites**: the stored body holds a
link or token (checked by reading the response type; `createShareLink`, `createCalendarFeed` and
`issueRecordQr` were also checked in the code, the rest should be confirmed when touched). Per
caller today, for 24 h. These are the fix in section 4, step 3.
- `academy/calendar-sync/connections.ts:146` connectCalendar
- `academy/scheduling/feeds.ts:216` createCalendarFeed
- `care/documents/queue.ts:190` attachDocumentFile
- `coaching/development/api-shares.ts:231` createShareLink
- `coaching/wearables/connect.ts:223` connectFootbar
- `platform/activity/api.ts:60` issueRecordQr
- `platform/tenancy/ai-top-ups.ts:238` buyAiTopUp
- `platform/tenancy/billing.ts:286` subscribeAcademyPlan
- `platform/tenancy/staff-photos.ts:803` reviewStaffPhoto
- `platform/tenancy/video-top-ups.ts:198` buyVideoTopUp
- `platform/verification/session.ts:61` createSession
- `platform/wallet/issue.ts:54` issuePass

Also seen, not in the groups: `platform/settings/write.ts:522` (`put:${a.userID}`, a settings write
whose answer may carry a secret setting; check it returns the masked form) is in group (c) below.
`comms/marketing/short-links.ts:179,239` and `platform/notifications/api.ts:436,460` mint public short
links (a code, not a secret or an expiring signature): group (c), low.

### (c) Academy-wide answers, 404 sites. Low

Operator or staff writes whose answer is the same for any caller of that academy (settings,
structure, scheduling, competition, marketing, finance, website, verification, ...). A key collision
between callers only repeats the same result, and since C-37 it cannot even do that. 174 of these
still authorise inside the callback (idem-sweep).

- `academy/attendance/history-import.ts`: 319
- `academy/calendar-sync/api.ts`: 54, 92
- `academy/calendar-sync/connections.ts`: 246
- `academy/competition/api.ts`: 245, 488, 724, 809, 1043
- `academy/competition/ladders.ts`: 390, 485, 560, 620, 715, 789, 870, 1039, 1118, 1189
- `academy/competition/match-events.ts`: 495
- `academy/facilities/api.ts`: 85
- `academy/facilities/blocks.ts`: 171, 193
- `academy/facilities/bookings.ts`: 290, 383
- `academy/facilities/facility-writes.ts`: 40, 180
- `academy/facilities/series.ts`: 366, 540, 624, 739
- `academy/facilities/venue-draft-ai.ts`: 124
- `academy/facilities/venues.ts`: 207, 290, 374
- `academy/front-desk/api.ts`: 89
- `academy/front-desk/approvals.ts`: 376, 658
- `academy/front-desk/passes.ts`: 103, 256, 360
- `academy/front-desk/reception.ts`: 356
- `academy/front-desk/till.ts`: 282, 362, 462, 537
- `academy/front-desk/visitors.ts`: 153, 251, 301
- `academy/people/athlete-avatar.ts`: 72
- `academy/people/athletes.ts`: 605, 797, 1003, 1078, 1192, 1565
- `academy/people/crm/leads.ts`: 202, 316, 436, 513, 590, 738, 844
- `academy/people/crm/registrations.ts`: 465, 660
- `academy/people/crm/waitlist.ts`: 329, 403, 499, 571, 634
- `academy/people/custom-fields.ts`: 90
- `academy/people/documents.ts`: 122, 197, 279, 346, 401, 468, 562
- `academy/people/guardians-import.ts`: 284
- `academy/people/guardians.ts`: 116, 250
- `academy/people/guests.ts`: 120
- `academy/people/invites.ts`: 937, 1019, 1103, 1163, 1292, 1364
- `academy/people/placements.ts`: 125, 220, 577, 685, 854
- `academy/people/quick-add.ts`: 70
- `academy/people/rosters.ts`: 315, 378, 425
- `academy/people/trials/trial-video.ts`: 94
- `academy/people/trials/trials.ts`: 287, 382, 495, 574, 645
- `academy/scheduling/api.ts`: 424, 553, 649, 1095, 1184, 1333
- `academy/scheduling/bookings.ts`: 211
- `academy/scheduling/history-import.ts`: 221
- `academy/scheduling/private-sessions.ts`: 692, 1071, 1252, 1352, 1456, 1628
- `academy/structure/api.ts`: 64, 107, 143
- `care/documents/queue.ts`: 107
- `care/documents/reminders.ts`: 75
- `care/documents/signatures.ts`: 103, 407
- `care/documents/templates.ts`: 92
- `care/medical/api.ts`: 745, 853, 936, 1013
- `care/safety/coach.ts`: 122
- `care/safety/console.ts`: 133
- `care/safety/family.ts`: 102
- `coaching/development/api-avatars.ts`: 140
- `coaching/development/api-awards.ts`: 225, 340, 472
- `coaching/development/api-cards.ts`: 129
- `coaching/development/api-goals.ts`: 979
- `coaching/development/api-gradings.ts`: 454, 536, 662, 899, 953
- `coaching/development/api-notes.ts`: 216, 280
- `coaching/development/api-pathways.ts`: 242, 328, 403
- `coaching/development/api-player-card.ts`: 207, 271, 366
- `coaching/development/api-scouting.ts`: 310, 394, 482, 564, 638
- `coaching/development/api-shares.ts`: 359
- `coaching/development/api-tests.ts`: 276, 566, 677
- `coaching/studio/ai.ts`: 130
- `coaching/studio/boards.ts`: 252, 397
- `coaching/studio/curricula.ts`: 259, 365, 426
- `coaching/studio/drills.ts`: 70, 174
- `coaching/studio/event-map.ts`: 155
- `coaching/studio/formations.ts`: 136, 184
- `coaching/studio/lineups.ts`: 132
- `coaching/studio/plans.ts`: 115
- `coaching/studio/props.ts`: 113, 238
- `coaching/studio/session-draft.ts`: 169
- `coaching/studio/sessions.ts`: 67, 208
- `coaching/video-analysis/api.ts`: 111, 228, 307, 358, 447, 612
- `coaching/video-analysis/highlights-api.ts`: 57, 91, 106
- `coaching/video-analysis/moment.ts`: 150
- `coaching/video-analysis/skills-api.ts`: 200, 245, 486
- `coaching/video-analysis/trial-day-api.ts`: 77, 111, 126, 141, 154, 194
- `coaching/wearables/api.ts`: 160, 191
- `comms/marketing/api-automations.ts`: 196, 260, 372
- `comms/marketing/api-campaigns.ts`: 456, 530, 687, 780, 850, 927
- `comms/marketing/api-consent.ts`: 159
- `comms/marketing/api-library.ts`: 182, 240, 406, 482, 821, 943
- `comms/marketing/api-referrals.ts`: 191
- `comms/marketing/short-links.ts`: 179, 239
- `comms/marketing/site-v2.ts`: 233, 414, 465, 514
- `comms/marketing/site.ts`: 154, 209
- `insights/assistant/guides.ts`: 168
- `insights/assistant/permissions.ts`: 233, 341
- `insights/assistant/workflows/api.ts`: 107
- `insights/reports/api.ts`: 284, 475, 549, 713
- `insights/reports/term-review.ts`: 195
- `platform/activity/api.ts`: 92
- `platform/activity/comments.ts`: 327, 449, 527
- `platform/ai/api.ts`: 1257, 1444
- `platform/ai/credits-api.ts`: 388
- `platform/audit/api.ts`: 226
- `platform/config/internal.ts`: 200, 330, 382
- `platform/forms/api.ts`: 69, 100, 146, 180
- `platform/iam/api.ts`: 145, 267
- `platform/iam/custom-roles.ts`: 92, 166
- `platform/iam/invites.ts`: 266, 434, 523
- `platform/iam/staff-import.ts`: 246
- `platform/identity/authority-members.ts`: 213, 413
- `platform/identity/sso.ts`: 642
- `platform/notifications/api.ts`: 278, 388, 436, 460
- `platform/notifications/channel-test.ts`: 36
- `platform/notifications/email-branding.ts`: 76
- `platform/notifications/endpoints.ts`: 170, 240
- `platform/notifications/jobs.ts`: 385, 640
- `platform/notifications/sms-api.ts`: 155, 263, 318
- `platform/ocr/api.ts`: 39, 61
- `platform/ocr/review.ts`: 31, 99
- `platform/ocr/submit.ts`: 62
- `platform/onboarding/api.ts`: 53, 80, 101, 122, 147
- `platform/onboarding/sample.ts`: 119, 259
- `platform/onboarding/start.ts`: 32
- `platform/person-registry/api.ts`: 38, 88, 124
- `platform/person-registry/registry.ts`: 294
- `platform/settings/write.ts`: 522
- `platform/support/api.ts`: 95
- `platform/support/operator-console.ts`: 298, 344, 378, 407, 455, 511, 548, 604
- `platform/support/operator.ts`: 312, 394, 461
- `platform/support/ops-jobs.ts`: 77
- `platform/support/ops-platform.ts`: 89, 160, 244, 285
- `platform/support/test-outbox.ts`: 111
- `platform/support/tickets.ts`: 397
- `platform/tenancy/account.ts`: 245, 336, 459, 608, 657, 869
- `platform/tenancy/api.ts`: 54, 180
- `platform/tenancy/brand-import.ts`: 78, 150
- `platform/tenancy/console.ts`: 803, 824, 964, 1028, 1089, 1272, 1446, 1543, 1620, 1699, 1836, 2051, 2404, 2468
- `platform/tenancy/domains.ts`: 432
- `platform/tenancy/erasure.ts`: 136, 185
- `platform/tenancy/jobs.ts`: 175
- `platform/tenancy/organizations.ts`: 224, 270, 339, 369, 399, 592, 690
- `platform/tenancy/plans.ts`: 457
- `platform/tenancy/policies.ts`: 211, 275, 317
- `platform/tenancy/readiness.ts`: 171
- `platform/tenancy/realms.ts`: 611, 973
- `platform/tenancy/reply-to.ts`: 189, 254
- `platform/tenancy/sandbox.ts`: 168, 276
- `platform/tenancy/seasons-rules.ts`: 177, 283, 406
- `platform/tenancy/signup.ts`: 192
- `platform/tenancy/staff-assignments.ts`: 296, 369, 475
- `platform/tenancy/staff-photos.ts`: 923
- `platform/tenancy/teams-bulk.ts`: 151
- `platform/tenancy/teams-import.ts`: 242
- `platform/tenancy/teams-season.ts`: 50
- `platform/tenancy/tenant-context.ts`: 119
- `platform/tenancy/theme-draft.ts`: 231, 286, 337
- `platform/tenancy/theme.ts`: 276
- `platform/tenancy/workspace-slug.ts`: 107
- `platform/verification/api.ts`: 54, 83
- `platform/verification/kyb.ts`: 185, 305, 384
- `platform/verification/open.ts`: 69, 205
- `platform/verification/review.ts`: 330
- `platform/wallet/api.ts`: 33
- `platform/webhooks/api.ts`: 67, 102, 145
- `platform/website/catalogue-versions.ts`: 289, 342, 445, 707
- `platform/website/content-pages.ts`: 459, 520, 606, 678
- `platform/website/content-redirects.ts`: 251, 337, 409, 492
- `platform/website/content-structure-api.ts`: 145, 199, 271
- `platform/website/promotions.ts`: 384, 465, 580
- `platform/website/providers.ts`: 154
- `platform/website/status.ts`: 85

### (d) Sites with a no-caller or missing actor, 4

- `academy/people/crm/registrations.ts:503` submitPublicRegistration
- `platform/support/ops-platform.ts:213` inviteOperator
- `platform/tenancy/demo-ops.ts:255` seedDemo
- `platform/tenancy/demo-ops.ts:278` resetDemo
