# Mobile revamp: inventory on the launch tip (25 Nov 2026)

Checked against `docs/plans/mobile-revamp-map-2026-11-16.md`. Tip: `launch/2026-11-25` at `b40bfa9571`, the base of
`feat/mobile-revamp-finish-2026-11-25`. Method: file presence and `git diff` between the tip and the revamp branches, a count
of kit-piece uses per screen (`HeroPoster`, `ToneGlow`, `StripeRow`, `Rise`, `Face`, `CountUp`, `CodeField` …), and the
recorded server gaps (`docs/plans/mobile-server-gaps-2026-11-17.md` on the revamp branches), re-checked on the tip.
Nothing was built, run or pushed for this inventory.

## The short version

- **On the launch tip, the revamp is almost entirely not started.** The tip has the map and one commit,
  `d985c686ae wip(mobile): kit pieces started by wave A builders (unfinished, not type-checked)` (merged on 16 Nov).
  That commit added 11 kit files. No screen on the tip uses any of them: 0 uses of `HeroPoster`, `ToneGlow`, `StripeRow`,
  `Rise`, `MediaStage`, `CountUp`, `ProgressRing`, `CodeField`, `SuccessTick` or `ProductLockup` under `app/` or `components/`
  outside `components/ui`.
- **Almost all of it was built later and never landed.** Between 17 and 20 Nov the mobile-revamp lane built waves A, B and
  most of C. The work was re-cut into the `land/mobile-revamp/x-*` pieces and consolidated as
  **`origin/land/mobile-revamp/x-unit-head` (`c36510e965`)**: 132 commits on main `0fc4e5be6` (20 Nov), 391 new and
  423 changed files in `apps/mobile`, about 1,000 strings each in en, ar and ru. The owner approved it as one unit (lead's
  ruling of 20 Nov, `handover/MOBILE-X-UNIT-FIXES.md`), with conditions B1 to B12 (these are in the head, commits
  `3e01408060`, `c2ac786838`, `9285bdb59c`). Launch work then held the lane ("phase 2 held by the Operator's order",
  `handover/mobile-revamp.md`), and the unit never boarded.
- **Follow-ups built after the unit** sit outside it: the y-07 to y-26 set (message actions, live room, surface ladder,
  network wiring pure half, staff Today counts, account-deletion fixes, …) is on `claude/mobile-revamp-5a407b` (`219653aa04`)
  and re-cut in `land/mobile-revamp/z4-v2-feedback-times` (`29bf7705e0`, which also carries the shared "feedback family"
  UI package). Saved clips is a single commit on `land/mobile-revamp/y-19-v3-saved-clips` (`6ce78cca18`).
- **Landing is mostly a merge, not a rebuild.** Main has changed only 20 of the unit's `apps/mobile` files since 20 Nov
  (safety, medical, consent, documents, settings, route modules, Maestro tours), so conflicts are small and in known places.
- **OTA check on the unit: passes.** The runtime version is `appVersion` (1.1.0, `app.json:203`). The unit adds no npm
  dependency, no `app.config.ts` or `app.json` change and no native module. Its `package.json` change only adds two lint
  scripts. Two parts of the branches stay **out** of the OTA landing: the `eas.json` credentials change (build config, not
  mine), and the `services/platform/wallet` change (first name only on the pass, server gap 1), which is a backend deploy
  and goes in its own PR.

Key: **done** = on the launch tip and finished. **partly** = on the tip, unfinished. **not started** = not on the tip.
"Built in unit" = finished in `x-unit-head`, waiting to land. "y-set" = in the later follow-ups only.

## Wave A: the kit

| Id | On the launch tip | Proof on the tip | Where the finished work is | Still missing after landing |
| --- | --- | --- | --- | --- |
| A1 programme tone | not started | no `components/brand/programme-tone.ts` | built in unit: `components/brand/programme-tone.ts` + test | P1 (see blockers) |
| A2 hero poster, tone pool | not started | no `hero-poster.tsx` / `tone-glow.tsx` | built in unit: `components/ui/hero-poster.tsx`, `tone-glow.tsx`, calm-routes test `components/ui/calm-screens.test.ts` | P1; a deep poster-ground token per programme (build lane) |
| A3 faces 24 to 64, AvatarGroup | partly (old wrappers only) | `components/ui/avatar.tsx`, `staff-avatar.tsx` without `Face` | built in unit: `Face`, `AvatarGroup` in `components/ui/staff-avatar.tsx` | character branch waits for P3 (no `character` field on the tip) |
| A4 media stage | partly (wip, unused) | `components/ui/media-stage.tsx` (+10/-1 vs unit) | built in unit | none |
| A5 count, ring, bars | partly (wip, unused) | `count-up.tsx`, `progress-ring.tsx`, `speed-bars.tsx` | built in unit (fixes to all three) | none |
| A6 Rise, skeleton, tick, live, halo | partly | `lib/motion.tsx`, `lib/motion-tokens.ts`; no `success-tick.tsx` | built in unit: `components/ui/success-tick.tsx`, `Rise` in `lib/motion.tsx` | P1 for live pulse and halo |
| A7 code field | not started | no `components/ui/code-field.tsx`; sign-in uses `InputOTP` directly | built in unit: `CodeField` + `CodeDisplay` | none |
| A8 product lockups | partly (wordmark fallback) | `components/ui/product-lockup.tsx`, `lockups.ts` (TODO map) | same in unit | **the eight lockup SVGs** (Pay, Studio, Shop, Showcase × light/dark): not in the brand package, not on the box |
| A9 external mark | not started | no `components/ui/external-mark.tsx` | built in unit (`ExternalMark`, `ExternalLink`, 7 users) | none |
| A10 illustration panel | partly (wip, unused) | `components/ui/illustration-panel.tsx` | built in unit; `Empty` uses it | none |
| A11 stripe row, photo card | partly (wip, unused) | `stripe-row.tsx`, `photo-card.tsx` | built in unit (stripe row +105/-36) | none |
| A12 pressed and disabled states | not started | no `components/ui/press.tsx` | built in unit: `press.tsx`, `pill.tsx` row height, `disabledReason`; the `check-pressed-state.mjs` lint | none |
| A13 tab bars | partly | `app/{family,athlete,coach,staff}/_layout.tsx` (coach and staff order differs from the boards) | built in unit: coach and staff order (+5/-5 each) | `lib/staff.ts` `staffTabs()` order (no visible effect) |
| A14 story ring | partly (wip, unused) | `components/ui/story-ring.tsx`, `story-ring-state.ts` | built in unit, used by the story tray | none |
| A15 kit gallery (dev only) | not started | no `app/kit.tsx` | built in unit: `app/kit.tsx` (redirects outside `__DEV__`) | none |

## Wave B: what a family does first

All B screens exist on the tip in the old look; "not started" means the revamp of that screen. "kit n" = kit-piece uses in
the unit's copy of the screen.

| Id | On the launch tip | Where the finished work is (proof) | Still missing after landing |
| --- | --- | --- | --- |
| B1 welcome, language, find academy | not started | unit: `app/welcome.tsx` (kit 10), `app/find-academy.tsx` (15), `app/onboarding.tsx` | check: academy logo and city in search results |
| B2 sign-in, phone, codes, magic link, forgot, verify, offline (HIGH) | not started | unit: `app/sign-in.tsx` (12), `phone-sign-in.tsx`, `forgot-password.tsx` (16), `verify-email.tsx`, `components/auth/offline-notice.tsx`; G5 fixes `2096f0594d` | y-set: sign-in follow-ups 102, 104, 106 (`85dde6600c`), date-of-birth pick (`83176aa258`) |
| B3 invite, accept, consent, ready (HIGH consent) | not started | unit: `app/have-invite.tsx`, `app/join/[token].tsx` (kit 17, +274), `app/consent.tsx` | **GAP 5**: the invite records no terms or privacy acceptance (frames 5 to 7 sit on the analytics consent) |
| B4 characters (HIGH consent) | not started | unit: `app/avatar.tsx` (kit 7), picker built behind `CHARACTER_PICKER_AVAILABLE = false` | **P3 / GAP 10**: no `character` field or 32-key asset map on the tip; y-set: avatar steps as a view switch (`7e0fea76d2`) |
| B5 security, 2FA, identity checks, deletion, suspended (HIGH) | not started | unit: new `app/security/index.tsx`, `security/two-factor.tsx` (+135), `account-deletion.tsx` | y-set: account deletion fixes (`922d41d53b`, `1c11b28a03`, `30e7c215c1`) |
| B6 switch academy, profile, scope, settings, Academorix ID | not started | unit: `app/switch-profile.tsx` (18), `app/settings.tsx`, `app/academorix-id/index.tsx` (19) | check: text size is a device or a stored setting |
| B7 family Home, announcements, offer | not started | unit: `app/family/(home)/index.tsx` (11), `app/announcements.tsx` | GAP 14: pictures on announcements and offers (tone ground meanwhile); check: a "session is on now" read for the live chip |
| B8 child profile, team, checklist, contact preferences | not started | unit: `app/players/[id].tsx` (+158/-214), `components/athlete-profile/profile-header.tsx`, `team-poster.tsx` | GAP 14: venue picture for the team page |
| B9 Family tab, add child, invites, quote permission | not started | unit: `app/enrollment/register.tsx`; `InviteAnswer`, `QuotePermission` built, mounted nowhere | **GAP 12**: guest invite kind, family trial-invite read, quote-permission consent, `useMyFamilyInvites` |
| B10 schedule, event, RSVP, calendar, directions | not started | unit: `app/rsvp-reason.tsx`, `app/calendar-subscribe.tsx` (13), `components/family/schedule-view.tsx` | GAP 14: venue thumbnail, event hero picture and host |
| B11 safety, pickup, medical, incidents, concern, documents (calm; HIGH special category) | not started | unit: `app/safety/verify/[eventId].tsx` (+315/-268), `safety/report-incident.tsx`, `safety/concern.tsx`, `documents/sign/[id].tsx`, `components/care/document-*` | main changed 8 of these files since 20 Nov (consent text, medical "held back", uploads refusal): careful merge; y-set: medical card version 0 (`7546c19312`), consent kind guard (`c80c4aa6b7`); GAP 19: incident draft and document queue offline |
| B12 notifications inbox, preferences, push reason | not started | unit: `app/notifications/index.tsx`, `notifications/preferences.tsx` (14) | none |
| B13 payments, invoice, pay, split, packs, refund (HIGH money) | not started | unit: `app/family/(payments)/payments.tsx` (21), `invoices/[id].tsx`, `pay-split.tsx` (+491), `refund/[orderId].tsx`, `components/commerce/refund-progress.tsx` | y-set: pay button waits while a payment is checked (`7dd2ecd19b`); GAP 18: refund `approved` status and VAT preview |
| B14 methods, wallet, offer, registration, extras (HIGH money) | not started | unit: `app/payment-methods/*`, `app/wallet.tsx` (+240), `enrollment/offer/[id].tsx` (21), `extras/[id].tsx` | y-set: wallet "checking / couldn't check" notes (`2e897df4bc`, `ab1af24412`) |

## Wave C: the rest

| Id | On the launch tip | Where the finished work is (proof) | Still missing after landing |
| --- | --- | --- | --- |
| C1 player card, award, trophies, share | not started | unit: `app/player-card/award-special.tsx`, part 63 (`components/player-card/*`) | P3 portrait; check: certificates as files |
| C2 progress, skills, goals, Footbar | not started | unit: `app/family/(progress)/progress.tsx` (12), `components/shared/athlete-progress.tsx` | none |
| C3 private sessions, fixtures | not started | unit: `app/private-sessions/index.tsx`, `app/competition/index.tsx` (25) | none |
| C4 messages | not started | unit: `app/messages/*` (inbox, thread, new; B4 guardian-copy send block) | y-set: reactions, edit, reply quote, pin, archive (`57bf7c5b9e`, `208ff11d42`, `65bb8ed64c`) |
| C5 community | not started | unit: `app/community/index.tsx`, `compose.tsx`, `components/community/post-card.tsx` | y-set: live room calm states (`6052b75d3f`, `a606ff44de`); GAP 13: spaces, pinned and poster posts |
| C6 stories, highlights, saved clips | not started | unit: `app/community/story.tsx`, `app/stories/drafts.tsx`, `community/player.tsx` | saved clips: `y-19-v3` `components/clips/saved-clips-list.tsx` (the phone side; **no service** exists); GAP 13: stickers, direct story posts, highlight-to-post hand-off |
| C7 shop home, collection, product, basket | not started | unit: new `app/shop/{index,basket}.tsx`, `shop/collection/[id].tsx`, `shop/product/[id].tsx` (gated, "not open yet") | **GAP 6**: no family catalogue read on the tip (only `useAdminProducts`) |
| C8 check-out, orders (HIGH money) | not started | unit: new `app/shop/checkout.tsx`, `app/orders/[id].tsx` (21) | **GAP 2**: no family place-order endpoint; **GAP 7**: collection points, collection code |
| C9 wallet pass (HIGH) | not started | unit: new `app/wallet-pass/[athleteId].tsx`, B1/B2/B5/B6/B7 conditions applied | **GAP 9**: not-valid reason, guardian flag; "already on this phone" **needs a store build** (PassKit native); **GAP 1** (server: first name only) |
| C10 tickets, staff ID, loyalty | not started | unit: `components/wallet/ticket-*`, `components/staff/me-id-*`, `components/shop/loyalty-*`, mounted nowhere | **GAP 8**: `WalletPassKind` is still `"membership"` only (`packages/academorix/api/src/wallet-passes.ts:10`); no loyalty contract |
| C11 Assistant, permissions, connect, usage, help | not started | unit: `components/ai/ai-poster.tsx`, `ai-panel.tsx`, `app/ai/usage.tsx` (13), `app/help/index.tsx` | GAP 18: "permissions chosen yet" flag; y-set: one sensitive vocabulary (`f9aaa1097b`) |
| C12 athlete Home, schedule, goals, Me, progress | not started | unit: `app/athlete/(home)/index.tsx` (+203), `components/athlete/home-poster.tsx`, `home-model.ts` | GAP 18: training streak |
| C13 coach Today, register, medical window | not started | unit: `app/coach/(today)/index.tsx` (23), `app/attendance/[eventId].tsx` (16), `components/coach/register-tile.tsx` | GAP 18: arrival time on a register mark |
| C14 coach roster, notes, plans, Me | not started | unit: `components/coach/roster-poster.tsx`, `app/coach/(plans)/plans.tsx` (15), `components/coach/coach-me.tsx` | none |
| C15 match, highlights queue, video, development | not started | unit: `app/match/[fixtureId]/live.tsx` (15), `summary.tsx`, `components/video/review-entry.tsx` | GAP 20: video-ready notices, retry, coach-wide list |
| C16 staff Today, inbox, athletes, incidents, medical team | not started | unit: `app/staff/(today)/index.tsx`, `app/staff/(inbox)/inbox.tsx` | y-set: staff Today counts, task events, push primer (`26dd42c25e` … `063faae815`) |
| C17 front desk, walk-in, payment, pickup, pay link (HIGH money) | not started | unit: `app/staff/(desk)/payment.tsx` (+440), `pickup.tsx` (B3 offline notice), `front-desk/gate.tsx` | y-set: desk order and pickup always tried (`329ed4ccec`, `759c413f4d`), registration offers payment (`0b5388fd87`); Tap to Pay **needs a store build** and Apple's entitlement |
| C18 staff Me, official photo, claims, tasks, week, payslips | not started | unit: new `app/staff/(me)/expense-new.tsx` (11), `components/staff/me-tasks.tsx`, `me-week.tsx`, `me-payslips.tsx` (mounted nowhere) | **GAP 11**: my payslips, credentials, tasks, checklists, shifts, website-photo consent |

## Blockers and decisions found

| # | Item | Effect |
| --- | --- | --- |
| P1 | `docs/standards/ui.md` still has no mobile look (poster, tone pool, live pulse, halo). The text is ready in `docs/plans/mobile-look-for-ui-md-2026-11-17.md` on the revamp branches. AGENTS.md rule 11 says a new pattern goes into ui.md first. | The ui.md text has to land with or before wave A. Who writes it (this lane or the build lane) needs a decision. |
| P3 | No athlete `character` field or asset map on the tip. | B4 and character faces stay behind their flag; nothing is faked. |
| Lockups | The eight lockup SVGs are missing. | `ProductLockup` draws the wordmark alone. |
| Network | `lib/connectivity.ts` is never fed the phone's real network state; `expo-network` is a new native module. | Offline guards stay inert on devices. **Needs a store build**; only the pure half (y-set) can ship OTA. |
| Server | GAPs 1, 2, 5 to 13 (table above); none is closed on the tip. | The screens ship gated or props-driven, as built. |

## Other branches checked

| Branch | What it is | Landed? |
| --- | --- | --- |
| `claude/mobile-revamp-5a407b` (`219653aa04`, 358 commits on 17 Nov main) | the build branch: unit content plus the y-set | No. Superseded by the land series. |
| `land/mobile-revamp/01…18-*`, `s-`, `t-`, `u-`, `v-`, `w-*` | earlier landing cuts | No. Superseded by `x-*`. |
| `land/mobile-revamp/x-*` → **`x-unit-head`** | the owner-approved unit | **No.** This is the base to land. |
| `land/mobile-revamp/y-01…y-06` | follow-ups G1 to G5, F36 | inside `x-unit-head` |
| `land/mobile-revamp/y-07…y-26` (+ `-v2`, `-v3`) | later follow-ups | No |
| `land/mobile-revamp/y-19-v3-saved-clips` | saved clips, phone side | No |
| `land/mobile-revamp/z*-v2` | x set + y set re-cut on the 19 Nov train, plus the shared feedback family (`packages/academorix/ui`, console and landing too) | No. The feedback family is cross-lane: I'd leave it out unless Selim assigns it. |
| `claude/mobile-revamp-adapt-04/05/07` | older adaptations (coach, staff, shop, desk) | content carried into the x pieces |
| `fix/mobile-permission-texts-2026-11-25` | permission text for the store (native; another lane) | not mine; skip |

## Proposed landing order (after your go)

1. **Wave A + B (PR 1):** merge `x-unit-head` onto this branch, resolve the 20 overlapping files in favour of main's later
   behaviour (consent, medical, uploads), drop `eas.json`, keep the wallet service change out. Add the ui.md mobile look
   text. Lint, format and the mobile typecheck only.
   The unit is one approved piece with shared files across waves (strings, kit, `route-modules.ts`), so splitting it by wave
   would mean hand-cutting files the owner approved together. My recommendation is to land the whole unit as the first PR
   and keep the later PRs per wave.
2. **y-set, wave B parts (PR 2):** sign-in, account deletion, medical v0, consent kind, wallet notes, pay button.
3. **y-set, wave C parts (PR 3):** messages actions, live room, staff Today, desk, surface ladder, view switch, network
   wiring (pure half only).
4. **Saved clips (PR 4)**, behind its gate, since no service exists.
5. **Server-side wallet first-name fix:** separate PR, backend, for the build lane.
6. Then the check request (`lane check-request mobile-revamp-finish`) for the tests, Maestro and reviews, with HIGH-risk
   screens getting two reviews.
