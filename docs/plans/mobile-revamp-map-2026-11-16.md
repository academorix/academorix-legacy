# Mobile revamp: the map and the order (16 Nov 2026)

Session: the mobile build session, worktree `.claude/worktrees/mobile-revamp-5a407b`, branch
`claude/mobile-revamp-5a407b` (cut from `build/integrate-2026-11-15` at `f2180b7ae`).
Design source (read-only): `~/Projects/figentra/academorix-mobile-design/` (`BOARDS.md`, `VISUAL-PASS.md`,
`notes/<Board>.md`, `site/mobile/b/<Board>.png|html`, `ASSETS.md`, `rules/`).
Rules: `AGENTS.md`, `docs/standards/ui.md` (sections 2 to 4, 5f, 5g), the owner's words in
`rules/decisions/`. This file is the plan; it changes as waves land.

## How to read the tables

- **Frames**: frame numbers on the board (`notes/<Board>.md` has one heading per number).
- **Today**: the route file under `apps/mobile/app/` that draws it now, or **new**.
- **Area**: where the work lands (`components/<dir>` plus the route).
- **Id**: the work id used in briefs and commit messages.
- **Server**: a contract gap. "none seen" means the hooks the screen uses today already carry the data;
  "check" means I could not confirm from hook names alone and the wave's first step is to confirm it;
  **GAP** means I looked and the contract lacks it. Gaps are recorded for the build lane, never faked in a screen.

What the map found in one paragraph: the app already has about 240 routes and almost every flow on the boards
exists. The revamp is mostly a new look on existing screens (hero posters, faces, media stages, programme
colour, motion, lockups) built from a small kit of shared pieces, plus a few screens that do not exist yet
(the shop storefront and basket, wallet tickets, staff ID and loyalty passes, story composer steps, saved
clips, staff tasks and shifts, the first-run character step).

## 0. Blocking facts before any screen

| # | Fact | Who |
| --- | --- | --- |
| P1 | `docs/standards/ui.md` does not hold the mobile look yet. Its index still says programme colour is for "tags, stripes, dots, calendar blocks, chart series" only, "no gradient on a UI surface" and "nothing loops except real progress and the AI streak". The boards use a hero poster in the programme tone, a tone pool behind the top of a screen, a live pulse and one breathing halo. `rules/UI-STANDARD-NOTICE.md` calls the look "a PROPOSAL until he has seen the redrawn boards". The owner's 16 Nov words ("everything drawn is built before launch") read as his yes, but the standard must say it before a screen ships it. Proposed text: section 6 below. | build lane writes it into ui.md |
| P2 | Brand Definition 1.1 lifted dark surfaces arrive from the build lane. Wave A consumes tokens only and adds none to `global.css` or the brand package. | build lane |
| P3 | Athlete characters: `character` on the avatar config, the brand asset set and the shared wrapper props arrive from the build lane. The picker grid and the first-run step are mine and wait for the prop names. | build lane |
| P4 | The `heroui-native-pro` MCP server timed out in this session (30 s connect). Agents must look components up; if it stays down they use the `heroui-native-pro` skill and the installed package's types, and say so in their report. | me; owner if it stays down |
| P5 | Scene photos are sample content for fixtures and store screenshots, not app assets. Screens show what the server returns; nothing is bundled from `scene-map.json`. | note |

## 1. Wave A: the kit in code (`apps/mobile/components/ui`, `components/brand`, `lib/motion.tsx`)

No screen changes in this wave except the tab bars. Every piece supports light and dark, right to left,
reduced motion (settled state), an accessible label, and tokens only.

| Id | Piece | Kit name on the boards | Today | Notes |
| --- | --- | --- | --- | --- |
| A1 | Programme tone: one function from a sport or programme key to its token set (stripe, poster ground, ring), lime when academy-wide | `p-team` `p-aquatic` `p-individual` `p-combat` `p-youth` | `components/brand/programme-tag.tsx`, `sport-surface.tsx` | from `sport(key)` in `@academorix/domain`, never `if (sportKey === …)`; needs P1 for poster and pool uses |
| A2 | Hero poster (deep programme tone, slash field, character or photo cut-out, eyebrow, title, optional one lime action) and the tone pool (`ToneGlow`) | `mk-hero`, `mk-glow` | new | calm screens never take it (a prop is not enough: the calm routes are listed in `lib/` and a test fails if one imports it) |
| A3 | Faces in four sizes 24 / 32 / 40 / 64: staff official photo + verified mark, athlete character or initials on the kit tile, guardian drawn avatar, initials on a round tile; `AvatarGroup` with +N | `mk-face`, `mk-kid`, `sp-pv` | `components/ui/avatar.tsx`, `role-avatar.tsx`, `staff-avatar.tsx` | extend the wrappers, no second avatar; character branch waits for P3 |
| A4 | Media stage: fixed ratios (1:1, 4:5, 16:9, 9:16), scrim, glass tag, slanted sticker, tone ground while loading, reserved box | `mk-media` | `components/community/media.tsx` | one stage for photo, clip poster, product shot, venue picture |
| A5 | Counting number (plays once, never for money), progress ring, speed bars that fill once | `mk-num`, `mk-ringp`, `mk-bars` | `components/brand/speed-bar.tsx`, `components/viz` | a lint test refuses `CountUp` next to `formatMoney` |
| A6 | Entrance order (`Rise` with an index), skeleton shimmer in the screen's shape, the success tick that draws itself, live pulse, one halo | `mk-rise`, `mk-sk`, `mk-draw`, `mk-live`, `mk-halo` | `lib/motion.tsx`, HeroUI `Skeleton` | motion tokens only; halo and live pulse need P1 |
| A7 | The moving code field: typed (HeroUI Native `InputOTP` wrapped) and shown (pickup code, order code, pass code): digits 90 ms apart, caret, success wave, one shake | `mk-otp` | `InputOTP` used directly in sign-in, verify, two-factor, pickup | already a MUST in ui.md 5f |
| A8 | Product lockup row: Pay, Studio, Shop, Showcase by Academorix, light and dark files | `mk-lockup` | new | assets from the brand package; if a lockup file is missing there it is a build-lane ask, not a local file |
| A9 | External mark after a link's words, mirrored in Arabic, announced | `mk-ext` | new (`components/ui`) | already a MUST in ui.md 5f; then an audit of every `Linking.openURL` |
| A10 | Illustration panel for empty, first-run and error states (theme-matched brand illustration, one sentence, one action) | brand illustrations | `components/ui/empty.tsx`, `components/brand/illustration.tsx` | replace icon-in-circle empties |
| A11 | Programme stripe row and the picture-first card (photo card with glass tag) | `mk-stripe` | `components/event-card.tsx`, `components/shared/announcement-card.tsx` | |
| A12 | Pressed and disabled states on every app pressable (0.97 spring, 50 % + reason), one size per chip row (28) | states board | `components/ui/styled.tsx`, `pill.tsx` | |
| A13 | Tab bars: the four persona bars checked against the boards (family Home · Schedule · Progress · Payments · Family; athlete Home · Schedule · Progress · Goals · Me; coach Today · Roster · Notes · Plans · Me; staff Today · Inbox · Athletes · Incidents · Me) | native tab bar | `app/*/_layout.tsx` | labels match today's; staff Desk tab shows only with the front-desk grant (check with the board `MobileStaffDesk`) |
| A14 | Story ring (unseen, seen, live, own) | story ring | `components/community/story-tray.tsx`, `follow-avatar.tsx` | viewer itself is wave C |
| A15 | A kit gallery route for development builds only (`app/kit.tsx`, not in production bundles' navigation) to check each piece beside `MobileKit.png` | `MobileKit` | new | removed from release navigation by `__DEV__` |

## 2. Wave B: what a family does first

### Arrival and sign-in

| Board | Frames | Today | Area | Id | Server |
| --- | --- | --- | --- | --- | --- |
| MobileArrivalSignIn | 1 welcome carousel, 2 language sheet | `welcome.tsx`, `onboarding.tsx`, `settings.tsx` | `components/onboarding`, `components/auth` | B1 | none seen |
| | 3 to 6 find academy (search, empty, code, loading) | `find-academy.tsx` | `components/auth` | B1 | check: academy logo and city in search results |
| | 7, 8 email sign-in and error; 9 phone (Arabic); 10, 11 code and wrong code | `sign-in.tsx`, `phone-sign-in.tsx` | `components/auth` | B2 | none seen (high risk: sign-in) |
| | 12 magic link, 13 forgot password, 14 verify email, 15 passkey prompt, 16 offline | `magic-link.tsx`, `forgot-password.tsx`, `verify-email.tsx`, `security/add-passkey.tsx` | `components/auth`, `components/security` | B2 | none seen |
| MobileArrivalInvite | 1, 14, 15 have an invite (code, offline, not found); 2, 3 link opening and the invite | `have-invite.tsx`, `join/[token].tsx` | `components/onboarding` | B3 | none seen |
| | 4 accept sheet, 5 to 7 consent and terms (Arabic, saving) | `join/[token].tsx`, `consent.tsx` | `components/onboarding` | B3 | none seen (high risk: consent) |
| | 8 about you, 9, 10 notifications reason and system question, 11 ready | `onboarding.tsx`, `notifications/push.tsx` | `components/onboarding` | B3 | none seen |
| | 12 expired, 13 registration not accepted, 16 staff invite | `join/[token].tsx`, `enrollment/index.tsx`, `security/identity-checks.tsx` | `components/onboarding`, `components/enrollment` | B3 | check: the academy's note on a declined registration |
| MobileArrivalCharacter + AthleteCharactersPhone | Character 1, 10 to 12 gallery (loading, Arabic, second child); Phone 1, 2, 4 first run one child at a time, filtered, opened later | `avatar.tsx` (parametric builder today) | `lib/avatar-page.tsx`, `components/onboarding` | B4 | **waits for P3**: `character` field, the 32-key asset map, wrapper props |
| | Character 2 colours (trim), 3 initials, 4 preview on the card, 5 to 9 saving, saved, failed, offline, no characters | `avatar.tsx` | same | B4 | check: trim colour is not in the avatar config I read about; ask the build lane whether it is stored |
| | Character 13 to 15 card photo consent, added, withdraw | `players/[id].tsx` (card photo), `safety/consents/[athleteId].tsx` | `components/player-card`, `components/safety` | B4 | none seen (high risk: consent) |
| | Character 16 Family tab entry; Phone 3, 5, 6 profile header, ask again, list of children; Phone 7, 8 card with character / photo; 9 Arabic | `family/(family)/family.tsx`, `players/[id].tsx` | `components/family`, `components/player-card` | B4, B7 | P3 |
| MobileArrivalSecurity | 1 security home, 2, 3, 15 passkeys and add, 14 offline | `settings.tsx`, `security/passkeys.tsx`, `security/add-passkey.tsx` | `components/security` | B5 | none seen (high risk: sessions) |
| | 4, 5 two-factor and backup codes; 6, 16 required gate | `security/two-factor.tsx`, `security/required.tsx` | `components/security` | B5 | none seen |
| | 7, 8 identity checks (UAE PASS hand-over with the external mark) | `security/identity-checks.tsx` | `components/security` | B5 | none seen |
| | 9, 10 delete account (calm), 11 suspended, 12, 13 loading and error | `account-deletion.tsx`, `suspended.tsx` | `components/security` | B5 | none seen (calm; high risk) |
| MobileArrivalSwitch | 1, 2, 13 to 16 switch academy and states; 3 switch profile; 4 to 6 the three homes after switching; 7 scope sheet | `switch-academy.tsx`, `switch-profile.tsx`, `switch-scope.tsx` | `components/settings` | B6 | none seen (tenant and scope from the session) |
| | 8 settings, 9 language, 10 appearance and text size | `settings.tsx` | `components/settings`, `components/appearance` | B6 | check: text size is a device preference or a stored setting |
| | 11, 12 Academorix ID and one link | `academorix-id/index.tsx`, `academorix-id/[linkId].tsx` | `components/settings` | B6 | none seen |

### Family home, children, schedule

| Board | Frames | Today | Area | Id | Server |
| --- | --- | --- | --- | --- | --- |
| MobileFamilyHome | 1, 2, 10 to 12, 16 Home (poster, stories row, refresh, loading, error, offline, Arabic); 13, 14 swimming | `family/(home)/index.tsx` | `components/family` (`next-up`, `child-card`, `match-day-card`), `components/community/home-strip.tsx` | B7 | check: one call that says "the session is on now" for the live chip |
| | 3 switch child sheet | inline today | `components/family` | B7 | none seen |
| | 4 notifications from the bell | `notifications/index.tsx` | `components/notifications` | B12 | none seen |
| | 5, 6 this week, pickup today, announcement cards, payment nudge | `family/(home)/index.tsx` | `components/family` | B7 | check: an announcement's picture (I found no image field on announcements) |
| | 7, 15 announcements | `announcements.tsx` | `components/shared/announcement-card.tsx` | B7 | same check |
| | 8 in-app offer | `components/marketing` | `components/marketing` | B7 | check: the offer's picture |
| | 9 first child | `family/(home)/index.tsx` empty state | `components/family` | B7 | none seen |
| MobileFamilyChild | 1, 4, 5, 7 to 9 child profile (poster, ring, coaches, scrolled, states, Arabic); 10 swimming | `players/[id].tsx` | `components/athlete-profile` | B8 | none seen (attendance stats and card rating exist) |
| | 2, 11 team page | `teams/[id].tsx` | `components/athlete-profile` | B8 | **GAP (check)**: a venue picture for the team page (no facility photo field found) |
| | 3 checklist (calm) | `checklist/[athleteId].tsx` | `components/athlete-profile` | B8 | none seen |
| | 6 contact preferences | `contact-preferences/[athleteId].tsx` | `components/settings` | B8 | none seen |
| MobileFamilyHousehold (no notes file) | 1, 8, 9 Family tab; 7 empty | `family/(family)/family.tsx` | `components/family/household.tsx` | B9 | none seen |
| | 2 add a child sheet | `enrollment/register.tsx` | `components/enrollment` | B9 | none seen |
| | 3 guest invite, 4 trial invite | `join/[token].tsx`, `enrollment/offer/[id].tsx` | `components/enrollment` | B9 | check: guest (visiting family) invite as its own kind |
| | 5, 6 quote permission and turning it off | new (check `share-academy.tsx`, `consent.tsx`) | `components/marketing` | B9 | **check**: a "may we quote you on the website" consent and its withdrawal |
| MobileFamilySchedule | 1, 9, 10 to 14 agenda, month, empty, error, Arabic, loading, offline | `family/(schedule)/schedule.tsx` | `components/family/schedule-view.tsx`, `components/schedule` | B10 | check: venue thumbnail per session (same facility photo gap) |
| | 2, 5, 6, 16 event detail (open day, session, gala, Arabic) | `events/[id].tsx` | `components/event` | B10 | check: an event's hero picture and host |
| | 3, 15 RSVP reason and answer saved | `rsvp-reason.tsx` | `components/family/rsvp-actions.tsx` | B10 | none seen |
| | 4, 7 calendar links | `calendar-subscribe.tsx` | `components/schedule` | B10 | none seen |
| | 8 directions (external mark) | `events/[id].tsx` | `components/event` | B10 | none |

### Safety and pickup (calm: no poster, no motion beyond loading and the tick)

| Board | Frames | Today | Area | Id | Server |
| --- | --- | --- | --- | --- | --- |
| MobileSafetyPickup | 1 safety home | `safety/index.tsx` | `components/safety` | B11 | none seen |
| | 2, 3, 12, 13, 15, 16 pickup people (list, add, empty, loading, offline, Arabic) | `safety/pickup/[athleteId].tsx`, `safety/pickup-person.tsx` | `components/safety` | B11 | none seen (special category: photos never cached offline) |
| | 4, 5 one-time code and cancel | `safety/code.tsx` | `components/safety` | B11 | none seen (shown code uses A7) |
| | 6 to 8, 14 coach release (scan, match, confirmed, expired) | `safety/verify/[eventId].tsx` | `components/safety` | B11 | none seen |
| | 9 gate pass | `safety/index.tsx` / `wallet` | `components/safety` | B11, C9 | see wallet gaps |
| | 10 staff desk gate taps | `front-desk/gate.tsx` | `components/front-desk` | C16 | none seen |
| | 11 where is my child | `safety/tracker/[athleteId].tsx` | `components/safety` | B11 | none seen |
| MobileSafetyMedical | 1, 2, 12 to 16 guardian card, edit, empty, loading, error, offline, Arabic | `safety/medical/[athleteId].tsx`, `safety/medical-edit.tsx` | `components/safety`, `components/care` | B11 | none seen (`gcTime: 0` stays) |
| | 3 consents, 4 access log | `safety/consents/[athleteId].tsx`, `safety/access/[athleteId].tsx` | `components/safety` | B11 | none seen |
| | 5 to 7 coach in and outside the window, clearance words | `safety/session/[eventId].tsx`, `medical/[athleteId].tsx` | `components/care` | C13 | none seen |
| | 8 to 11 staff overview, record clearance, reason dialog, staff profile | `medical/team.tsx`, `staff/clearance/[athleteId].tsx`, `medical/[athleteId].tsx` | `components/care`, `components/staff` | C16 | none seen |
| MobileSafetyIncidents | 1 to 6 report in four steps; 15 offline draft | `safety/report-incident.tsx` | `components/safety` | B11 | none seen |
| | 7 guardian lock screen (system; wording is the server's) | none (push) | n/a | n/a | check the push text names no child |
| | 8, 9, 12 to 14, 16 guardian reports, detail and sign-off, states | `safety/incidents.tsx`, `safety/incident/[id].tsx` | `components/safety` | B11 | none seen |
| | 10 return to play | `safety/incident/[id].tsx` | `components/safety` | B11 | none seen |
| | 11 staff queue | `staff/(incidents)/incidents.tsx` | `components/staff` | C16 | none seen |
| MobileSafetyConcern | 1 to 3, 14 to 16 raise a concern | `safety/concern.tsx` | `components/safety` | B11 | none seen (the raiser never reads it back) |
| | 4 lead lock screen | none (push) | n/a | n/a | check the push text |
| | 5, 6, 12, 13 lead's cases | `cases/index.tsx`, `cases/[id].tsx` | `components/safety` | B11 | none seen |
| | 7 safety alerts, 8 emergency notice, 9 roll-call | `safety/alerts.tsx`, `safety/roll-call/[id].tsx` | `components/safety` | B11 | none seen |
| | 10, 11 read-only and suspended academy | `suspended.tsx`, app shell | `components/config-gate.tsx` | B11 | none seen |
| MobileSafetyDocuments | 1, 10 to 13 list and states | `documents/index.tsx` | `components/care` | B11 | none seen |
| | 2 form | `forms/[key].tsx` | `components/shared/stored-form-view.tsx` | B11 | none seen |
| | 3 to 5, 16 read, sign, signed copy, Arabic | `documents/sign/[id].tsx` | `components/care` | B11 | none seen |
| | 6, 7, 9, 14, 15 add a document, scan result, rejected, offline queue | `documents/new.tsx` | `components/care` | B11 | none seen |
| | 8 guest waiver | `documents/sign/[id].tsx` | `components/care` | B11 | check: a per-visit guest waiver |

### Payments and notifications

| Board | Frames | Today | Area | Id | Server |
| --- | --- | --- | --- | --- | --- |
| MobileMoneyPayments | 1, 10, 11, 13, 15 Payments tab and states | `family/(payments)/payments.tsx` | `components/family`, `components/commerce` | B13 | none seen |
| | 2, 3 invoice and before you pay | `invoices/[id].tsx` | `components/commerce` | B13 | none seen |
| | 4, 5, 12, 16 pay sheet, paying, failed, Arabic | `pay/[invoiceId].tsx`, `pay-split.tsx` | `components/commerce` | B13 | none seen (high risk: money; amounts never animate) |
| | 6 receipt | `pay/[invoiceId].tsx` | `components/commerce` | B13 | none seen |
| | 7 pause a plan | `components/family/membership-actions.tsx` | `components/family` | B13 | none seen |
| | 8 split payment | `pay-split.tsx` | `components/commerce` | B13 | none seen |
| | 9 plans and packs | `packs.tsx` | `components/commerce` | B13 | none seen |
| | 14 refund | `refund/[orderId].tsx` | `components/commerce` | B13 | check: refund states (requested, approved, sent) and VAT returned on the family read |
| MobileMoneyMethods | 1, 10 to 13, 15 payment methods and states; 2, 14, 16 add a card, refused | `payment-methods/index.tsx`, `payment-methods/new.tsx` | `components/family/payment-method-row.tsx` | B14 | none seen (card fields stay the provider's) |
| | 3 wallet and credits | `wallet.tsx` | `components/commerce` | B14 | none seen |
| | 4 check-in pass | `safety/index.tsx` / new | `components/commerce` | C9 | see wallet gaps |
| | 5, 6 enrolment offer and accepted | `enrollment/offer/[id].tsx` | `components/enrollment` | B14 | none seen |
| | 7, 8 registration and declined | `enrollment/register.tsx`, `enrollment/index.tsx` | `components/enrollment` | B14 | none seen |
| | 9 extra session | `extras/[id].tsx` | `components/commerce/extras-waiting.tsx` | B14 | none seen |
| MobileCommsNotifications | 1, 10 to 14, 16 inbox, states, swipe | `notifications/index.tsx` | `components/notifications` | B12 | none seen |
| | 2 opened session | `events/[id].tsx` | `components/event` | B10 | none |
| | 3, 4, 7, 9, 15 preferences, offers and news, quiet hours, what we send, coach | `notifications/preferences.tsx` | `components/notifications` | B12 | none seen (quiet hours exist) |
| | 5, 6 reason first, system prompt | `notifications/push.tsx` | `components/notifications` | B12 | none |
| | 8 lock screen (system) | none | n/a | n/a | server text |

## 3. Wave C: the rest

| Board | Frames | Today | Area | Id | Server |
| --- | --- | --- | --- | --- | --- |
| MobileFamilyPlayerCard | 1, 2, 11 to 16 card front, flip back, states | `players/[id].tsx` | `components/player-card` | C1 | P3 for the character portrait |
| | 3 to 5 swimming and under-10 cards | same | same | C1 | none seen |
| | 6 card with the agreed photo | same | `card-portrait.tsx` | C1 | none seen |
| | 7 special award sheet | `player-card/award-special.tsx` | `components/player-card` | C1 | none seen |
| | 8 trophy shelf | `players/[id].tsx` (awards) | `components/development` | C1 | check: certificates as files |
| | 9 share image (Showcase lockup) | `components/player-card/share-card-button.tsx` | same | C1 | none seen |
| | 10 wallet pass preview | new entry | `components/commerce` | C9 | see wallet gaps |
| MobileFamilyProgress | 1, 2, 12 to 16 Progress tab and states | `family/(progress)/progress.tsx` | `components/shared/athlete-progress.tsx` | C2 | none seen |
| | 3, 4 skills and gradings | `development/[athleteId].tsx`, `development/gradings/*` | `components/development` | C2 | none seen |
| | 5, 6 skills challenge film and result | `development/skills/*` | `components/skills` | C2 | none seen (consent gate stays) |
| | 7, 8 goals | `goals/*` | `components/goals` | C2 | none seen |
| | 9 to 11 Footbar | `footbar/*` | `components/wearables` | C2 | none seen (module off in production) |
| MobileFamilyScheduleSessions | 1 to 5, 11, 12 private sessions | `private-sessions/*` | `components/private-sessions` | C3 | none seen |
| | 6 to 10 fixtures, report, results, table | `competition/*` | `components/competition` | C3 | none seen |
| MobileFamilyShop | 1, 9 to 12 shop home and states | **new** (`shop/index`) | new `components/shop` | C7 | **GAP**: a family read of the catalogue (products, collections, pictures, sizes, sold-out); only `useAdminProducts` and `usePackCatalogue` exist |
| | 2 kit collection, 3 product | **new** (`shop/collection/[id]`, `shop/product/[id]`) | `components/shop` | C7 | **GAP**: collections, product pictures, variants |
| | 4 kit pack | `packs.tsx` | `components/commerce` | C7 | check: a kit pack differs from a session pack |
| | 5 kit prompt after registration | new sheet on Home | `components/shop` | C7 | **GAP (check)**: "this child's team needs this kit" |
| | 6 to 8 basket | **new** (`shop/basket`) | `components/shop` | C7 | basket is device state; totals come from `useOrderQuote` |
| MobileFamilyShopOrders | 1 to 3 check-out, pay sheet, placed | **new** (`shop/checkout`) | `components/shop`, `components/commerce` | C8 | **GAP (check)**: collection points with a venue picture and who hands over |
| | 4, 10, 11 orders list | `orders/index.tsx` | `components/commerce/order-row.tsx` | C8 | check: product thumbnail per order line |
| | 5, 6, 9 one order, collection code | `orders/[id].tsx` | `components/commerce` | C8 | check: collection code on the family read |
| | 7 return, 8 refund | `return/[orderId].tsx`, `refund/[orderId].tsx` | `components/commerce` | C8 | none seen |
| MobileFamilyWalletPass | 1, 6, 10, 14 add from the child profile (already added, second guardian, second child) | **new** button on `players/[id].tsx` | `components/commerce` (`wallet-pass`) | C9 | `useWalletPasses`-style hooks: the contract (`wallet-passes.ts`) exists, **check** the React hooks; **GAP**: "already added on this phone" is device state (PassKit `containsPass`), needs a native module decision |
| | 2 to 5, 13, 15 system sheet, Wallet, lock screen | system | n/a | C9 | server: PassKit web service and push updates are not built (per `rules/WALLET-PASSES-DAY1.md`) |
| | 7 Android in-app pass, 8 Google pass | **new** | `components/commerce` | C9 | owner allowed the no-name Google pass on 16 Nov; server side with the build lane |
| | 9, 11, 12, 16 remove, new phone, ended, stopped | **new** | same | C9 | **GAP (check)**: why a pass is not valid (ended, stopped by the academy) |
| MobileWalletTickets | 1 to 6, 14 to 16 trial and event tickets | **new** | `components/commerce`, `components/event` | C10 | **GAP**: `WalletPassKind` is `"membership"` only; tickets (admits N, used, cancelled) are missing |
| | 7 to 9 staff ID | **new** on `staff/(me)/me.tsx`, `coach/(me)/me.tsx` | `components/staff` | C10 | **GAP**: staff ID pass kind |
| | 10 to 13 shop loyalty | **new** | `components/shop` | C10 | **GAP**: loyalty (stamps, points, reward) has no contract at all |
| MobileCommsMessages | 1, 8 to 10, 12 to 14 inbox, states, coach inbox, search | `messages/index.tsx` | `components/messages` | C4 | none seen |
| | 2 to 7, 11, 15 thread, new, attach, actions, report, hidden, offline, details | `messages/[id].tsx`, `messages/new.tsx` | `components/messages` | C4 | none seen |
| | 16 lock screen | system | n/a | n/a | server text |
| MobileCommsCommunity | 1 to 4 feed, carousel, clip post, pinned and poster | `community/index.tsx` | `components/community/post-card.tsx` | C5 | none seen |
| | 5 to 7 post, comments, reactions (counts only) | `community/[id].tsx`, `comments.tsx`, `reactions.tsx` | `components/community` | C5 | none seen |
| | 8 write a post, 9 space photos | `community/compose.tsx` | `components/community` | C5 | **check**: "spaces" and a space's photo album (no `Space` hook found) |
| | 10 live match | `community/live/[id].tsx` | `components/community` | C5 | none seen (video flag off everywhere) |
| | 11 report, 12 rules | `community/report.tsx`, `rules.tsx` | `components/community` | C5 | none seen |
| MobileCommsCommunityStates | 1 blocked, 2 waiting for a moderator, 3 to 7 states, 8 to 12 Arabic | `community/blocked.tsx`, `decide.tsx`, `index.tsx` | `components/community` | C5 | none seen |
| MobileCommsStories | 1 ring states; 2 to 5, 13 to 16 viewer | `community/story.tsx`, `story/[id].tsx` | `components/community/story-tray.tsx`, `components/story` | C6 | none seen for viewing (`useCommunityStories`, `useViewStory`, `useMarkStorySeen`) |
| | 6 sending a reaction, 7 paused on hold | `community/story.tsx` | same | C6 | **check**: a reaction on a story |
| | 8 seen count | same | same | C6 | **check**: a seen count for the author (a count only, never names) |
| | 9 to 11 pick a picture, add a sticker, share to a space | `stories/drafts.tsx` (drafts today) | `components/story` | C6 | **GAP (check)**: stickers (score sticker) and posting a story directly; today stories come from drafts |
| | 12 report a story | `community/report.tsx` | `components/community` | C6 | check: report target kind "story" |
| | open questions in the notes | | | | who may post a story (board assumes staff only): build lane / owner |
| MobileCommsHighlights | 1 to 3, 8, 11 to 15 clip feed and states | `community/player.tsx` | `components/community/immersive-item.tsx`, `clip-player.tsx` | C6 | none seen |
| | 4 comments, 5 send to a thread, 7 details, 16 report | `community/comments.tsx`, `share.tsx`, `report.tsx` | `components/community` | C6 | none seen |
| | 6 saved clips | **new** | `components/community` | C6 | **GAP**: saving a clip (no hook, no contract) |
| | 9, 10 post a Studio clip, waiting for a moderator | `match/highlights-queue.tsx`, `community/compose.tsx` | `components/video`, `components/community` | C6 | check: hand-off from a highlight to a community post |
| | open questions in the notes | | | | who may post a clip: build lane / owner |
| MobileCommsAssistant | 1 to 6, 13 to 16 first use, ready, cited answer, blocks, approval, thinking, states, coach | `components/ai/chat` (opened from the tab accessory) | `components/ai` | C11 | none seen (lime and speed bars only) |
| | 7 permissions, 8 connect, 9 connected apps, 10 usage | `ai/permissions.tsx`, `ai/connect.tsx`, `ai/connected-apps.tsx`, `ai/usage.tsx` | `components/ai` | C11 | none seen |
| | 11, 12 help and help chat | `help/index.tsx`, `help/chat.tsx` | `components/settings` | C11 | none seen |
| MobileAthleteHome | 1, 8 to 12 Home and states | `athlete/(home)/index.tsx` | `components/athlete` | C12 | **GAP (check)**: a training streak for the athlete (only a report field named streak found) |
| | 2, 14 schedule and session (read-only answers) | `athlete/(schedule)/schedule.tsx`, `events/[id].tsx` | `components/schedule` | C12 | none seen |
| | 3, 4, 13, 15 goals | `athlete/(goals)/*`, `goals/new.tsx` | `components/goals` | C12 | none seen |
| | 5, 6, 7, 16 Me, switch profile, adult athlete, language and look | `athlete/(me)/me.tsx` | `components/shared/me-screen.tsx` | C12 | none seen (under 18: no payments, no Assistant: the server's flags) |
| MobileAthleteProgress | 1, 2, 11 to 15 skills and gradings | `athlete/(progress)/progress.tsx` | `components/shared/athlete-progress.tsx` | C12 | none seen |
| | 3, 4 challenge and result; 16 consent gate | `development/skills/record.tsx` | `components/skills` | C12 | none seen |
| | 5, 6 new goal, team goal | `goals/new.tsx`, `goals/team.tsx`, `goals/action.tsx` | `components/goals` | C12 | none seen |
| | 7 Footbar, 8 trophies | `footbar/*`, awards | `components/wearables`, `components/development` | C12 | none seen |
| | 9, 10 my role | `my-role/*` | `components/athlete` | C12 | none seen |
| MobileCoachToday | 1, 11 to 15 Today and states; 2 schedule | `coach/(today)/index.tsx`, `schedule.tsx` | `components/coach` | C13 | none seen |
| | 3, 4 session card, RSVP reasons | `events/[id].tsx` | `components/event` | C13 | none seen |
| | 5, 6, 16 register (tiles as switches), late arrival, register sent | `attendance/[eventId].tsx` | `components/shared/attendance-panel.tsx` | C13 | none seen |
| | 7, 8 medical card in and outside the window | `safety/session/[eventId].tsx` | `components/care` | C13 | none seen (calm, never cached) |
| | 9 pickup check | `safety/verify/[eventId].tsx` | `components/safety` | B11 | none seen |
| | 10 quick message | `messages/new.tsx` | `components/messages` | C13 | none seen |
| MobileCoachRoster | 1, 10 to 14, 16 roster and states | `coach/(roster)/roster.tsx` | `components/coach` | C14 | none seen |
| | 2, 3, 15 one player, status words, clearance expiring | `players/[id].tsx`, `medical/[athleteId].tsx` | `components/athlete-profile`, `components/care` | C14 | none seen |
| | 4, 5 team detail, availability | `teams/[id].tsx` | `components/coach` | C14 | none seen |
| | 6, 7 notes | `coach/(notes)/notes.tsx` | `components/coach-notes` | C14 | none seen |
| | 8 plans | `coach/(plans)/plans.tsx` | `components/studio` | C14 | none seen (Studio lockup) |
| | 9 Me with the official photo | `coach/(me)/me.tsx`, `official-photo.tsx` | `components/shared/me-screen.tsx` | C14 | none seen |
| MobileCoachMatch | 1 to 5, 12 to 16 mode, line-up, live scoring, goal, options, states | `match/[fixtureId]/mode.tsx`, `live.tsx`, `studio/lineup/[id].tsx` | `components/competition`, `components/studio` | C15 | none seen |
| | 6, 7 highlights queue, confirm a number | `match/highlights-queue.tsx`, `match/[fixtureId]/highlights.tsx` | `components/video` | C15 | none seen |
| | 8 to 10 summary, video results, video summary | `match/[fixtureId]/summary.tsx`, `video-results.tsx`, `video-summary.tsx` | `components/video` | C15 | none seen |
| | 11 table | `competition/table/[competitionId].tsx` | `components/competition` | C15 | none seen |
| MobileCoachDevelopment | 1 to 3, 12 to 15 assess, share | `assess.tsx` | `components/development` | C15 | none seen |
| | 4, 5 tests | `tests/index.tsx`, `tests/[teamId].tsx` | `components/development` | C15 | none seen |
| | 6, 7 skill result, new challenge | `development/skills/*` | `components/skills` | C15 | none seen |
| | 8 gradings | `development/gradings/*` | `components/development` | C15 | none seen |
| | 9 to 11 team goals, add, check-in | `goals/team.tsx`, `goals/new.tsx`, `goals/[id].tsx` | `components/goals` | C15 | none seen |
| | 16 card suggestions | `assess.tsx` (suggestions) | `components/development` | C15 | none seen (`useAttributeSuggestions`) |
| MobileStaffToday | 1, 2, 9 to 13 Today and states | `staff/(today)/index.tsx` | `components/staff` | C16 | none seen |
| | 3 to 5, 14, 15 inbox approvals, duplicate alert, approved | `staff/(inbox)/*` | `components/staff` | C16 | none seen |
| | 6 expense with receipt | `staff/(inbox)/expense/[id].tsx` | `components/staff` | C16 | none seen |
| | 7, 8 athletes list and one athlete | `staff/(athletes)/*` | `components/staff` | C16 | none seen |
| | 16 incidents by role | `staff/(incidents)/*` | `components/staff` | C16 | none seen |
| MobileStaffDesk | 1, 11 to 15 desk home and states | `staff/(desk)/index.tsx` | `components/front-desk` | C17 | none seen |
| | 2 scan and look-up, 3 visitors, 4 credentials | `front-desk/gate.tsx`, `visitors.tsx`, `credentials.tsx` | `components/front-desk` | C17 | none seen |
| | 5 walk-in, 6 take payment, 9 receipt | `staff/(desk)/walk-in.tsx`, `payment.tsx` | `components/front-desk` | C17 | none seen (high risk: money) |
| | 7, 8 Tap to Pay set-up and tap | `staff/(desk)/payment.tsx` | `components/front-desk` | C17 | check: Tap to Pay on iPhone needs Apple's entitlement and the owner's acceptance; code path behind `frontDesk.mobilePayments` |
| | 10 slide to release | `staff/(desk)/pickup.tsx` | `components/front-desk` | C17 | none seen |
| | 16 pay link or QR | `components/commerce/pay-link-button.tsx` | `components/front-desk` | C17 | none seen (`useCreateInvoicePaymentLink`) |
| MobileStaffMe | 1 to 5, 12 to 15 official photo flow and Me | `staff/(me)/me.tsx`, `official-photo.tsx` | `components/staff`, `components/shared/photo-field.tsx` | C18 | none seen (`useMyStaffPhoto`, `useSubmitMyStaffPhoto`) |
| | 6 where my photo shows (website needs my own yes) | new section | `components/staff` | C18 | **check**: a staff member's own consent to the public website |
| | 7 credentials expiry | `front-desk/credentials.tsx` / Me | `components/staff` | C18 | check: my own credentials read |
| | 8, 9 tasks and a checklist; 10 my week (shifts) | **new** | `components/staff` | C18 | **GAP**: staff tasks, checklists and shifts for the member (Operations and workforce, pulled into launch on 16 Nov; no contract found) |
| | 11 empty | same | same | C18 | same |
| | 16 pay and claims | `staff/(inbox)/expense/[id].tsx` for claims; payslips **new** | `components/staff` | C18 | **GAP (check)**: "my payslips" for the staff member with the bank account masked (finance has payslips for payroll roles; I found no self-service read) |

Boards with no screens of their own: `Cover` (the cover), `MobileKit` (the look; checked against the dev-only kit gallery, A15).

## 4. The order

**Wave A (now).** A1 to A15. Two builders at most, no shared files:
1. builder 1: A5, A6, A7, A9, A12 (motion and small pieces: `lib/motion.tsx`, new files under `components/ui`).
2. builder 2: A4, A8, A10, A11, A14 (media stage, lockups, illustration panel, stripe row, story ring).
3. then, after P1 to P3 answers: A1, A2, A3 (programme tone, poster, faces) and A13, A15.
Each change: typecheck, lint, tests, `platform-reviewer` PASS, then one simulator look at the kit gallery
(English and Arabic, light and dark, small and large phone) when memory allows.

**Wave B.** B1 and B2 (sign-in) → B3 (invite and consent) → B5, B6 (security, switch, settings) → B7, B8, B9
(home, child, household) → B10 (schedule) → B11 (safety, calm) → B13, B14 (payments, methods) → B12
(notifications) → B4 (characters, when P3 lands; earlier if the build lane is ready).

**Wave C.** C1, C2, C3 (card, progress, sessions and fixtures) → C4 (messages) → C5, C6 (community, stories,
highlights) → C11 (Assistant) → C12 (athlete) → C13, C14, C15 (coach) → C16, C17, C18 (staff) → C7, C8 (shop:
after the catalogue contract) → C9, C10 (wallet passes: after the pass kinds and the signing decisions).

High risk, named in every hand-off: sign-in and sessions (B2, B5), consent (B3, B4), money (B13, B14, C8, C17),
special-category data (B11, C13, C16), theme files (none edited by this session).

## 5. Open questions

For the build lane (academorix-legacy-8c):
1. P1: will you write the mobile look into `docs/standards/ui.md` (text in section 6), and may I build the kit
   pieces that need it (poster, tone pool, live pulse, halo) while you do?
2. P2: when do the lifted dark tokens land on integrate, and under which token names?
3. P3: the avatar wrapper prop names, the asset set's import path, and whether the trim colour (board
   MobileArrivalCharacter frame 2) is stored.
4. Lockup files for Pay, Studio, Shop and Showcase by Academorix (light and dark): are they in the brand
   package for native, and under which export?
5. The contract gaps marked **GAP** above: family catalogue and collections, collection points, loyalty,
   ticket and staff-ID pass kinds, pass "not valid" reasons, saved clips, story stickers and direct story posts,
   staff tasks / checklists / shifts, my payslips, the athlete streak, pictures on announcements, offers,
   events and venues. Which of these are you building, and which should the screens show as "Coming" for now?
6. May I add a dev-only route `app/kit.tsx` and new files under `packages/academorix/brand` if a lockup is missing,
   or do you add those?

For the design lane (Academorix Launching):
1. `MobileFamilyHousehold` and `AthleteCharactersPhone` have no notes file; I work from the captions. Say if
   notes are coming.
2. Board vs standard: the boards show Select-style rows in several notes ("Select"); ui.md bans a raw select
   on mobile and uses `SearchableSelect` / a bottom sheet list. I build the standard's picker.
3. `MobileStaffToday` tab bar shows Today · Inbox · Athletes · Incidents · Me; the app also has a Desk tab for
   front-desk staff. I keep Desk for people with the grant unless you say otherwise.
4. The stories and highlights open questions in your notes (who may post) go to the owner through you.
5. `MobileFamilyShop` says "Marked Coming: sample prices only". The owner's 15 Nov answer says Shop is before
   Oryx and "All four say Live". I build it live once the catalogue contract exists; confirm the boards'
   "Coming" marks are stale.

For the owner (only if the lanes cannot answer): none yet.

## 6. Proposed text for ui.md (mobile look; for the build lane to place)

> **Mobile: the look (owner, 15 and 16 Nov 2026).** On mobile the programme colour of a session, team or child
> may also tint (a) the hero poster that opens a tab root or the first screen of a flow, (b) a tone pool behind
> the top of a screen, (c) a face's ring and a media stage's ground. Academy-wide things take the accent. The
> poster and the pool are artwork (the gradient exception). The accent stays the one action colour, one
> accent action per screen, never white. Shared components only: `HeroPoster`, `ToneGlow`, `MediaStage`,
> `StoryRing`, `StripeRow`, `CountUp`, `ProgressRing`, `SpeedBars`, `CodeField`, `ProductLockup`,
> `ExternalMark`, `IllustrationPanel`; no screen draws its own. Motion: entrances, counts, rings and bars play
> once; loops only for live, a story's or clip's progress and loading; one halo per screen at most; money
> never animates; reduced motion shows the settled state. Safeguarding, medical, incident and account-deletion
> screens take no poster and no motion beyond loading and the success tick. Story, highlights, live video,
> camera and scanner screens are always dark.

## 7. Answers received

**Design lane, 16 Nov (to the five questions in section 5):**
1. No notes exist for `MobileFamilyHousehold` and `AthleteCharactersPhone`. Work from the captions and
   `rules/ATHLETE-CHARACTERS-DAY1.md`; the design lane will write both files and say when they are in the folder.
2. Build the standard's picker. No frame needs a raw select.
3. Keep the Desk tab for people with that grant; the board shows a staff member without it.
4. The "Coming" marks on the shop boards are stale. Shop is live at launch; build it live once the catalogue
   contract exists.
5. Who may post a story or a clip goes to the owner. Until he answers: staff post; families and athletes view,
   react and save; the permission is read from the server so it can widen without a screen change.
