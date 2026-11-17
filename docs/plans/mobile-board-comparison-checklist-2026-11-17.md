# Mobile board comparison checklist (17 Nov 2026)

For the owner, or a session on the Mac that has the design folder. Every screen in `apps/mobile` was rebuilt on the build box without the 42 board pictures, the board HTML or the notes. Each screen was built from the rows of `docs/plans/mobile-revamp-map-2026-11-16.md`, from `docs/standards/ui.md` and from the kit. Each commit message listed what "needs the board". This file turns those lists into checkboxes, one section per work id.

Sources: `git log --oneline d985c686a..HEAD` and the body of each feature commit, the map (frame lists, routes, work ids), `docs/plans/mobile-revamp-parked-2026-11-17.md` (gaps) and `docs/plans/mobile-kit-guide-2026-11-17.md` (what is gated). Nothing in this file was checked against a running app.

## 1. How to use

1. Open a development build of the app (`apps/mobile`) on a simulator or a phone, and open the board picture (`site/mobile/b/<Board>.png`, with `notes/<Board>.md` for the frame numbers) beside it. Frame numbers below are the map's.
2. Look at every screen in all of these, not only the default:
   - light and dark (the story, highlights, live video, camera and scanner screens are always dark by design);
   - English and Arabic (Arabic mirrors the layout; code fields stay left to right);
   - a small phone (iPhone SE size) and a large phone (Pro Max size), and the largest text size;
   - reduced motion on (the settled state shows, nothing loops except the live pulse as a still dot).
3. For the kit itself, open the dev-only gallery at `/kit` (deep link `academorix:///kit`) next to `MobileKit.png`. It renders nothing in a release build. The "Replay animations" button (`kit.replay`) replays everything that plays once. All four product lockups show the wordmark alone until the lockup art exists.
4. Tick a box when the screen matches the board, or write the difference beside it. A "gated" screen shows an unavailable state, or is mounted nowhere, because the server has no contract for it yet. Compare its look through the dev build or a unit render, and do not count the missing data as a mismatch.
5. Wording: every string is in `packages/figentra/i18n/locales/` (en, ar, ru). If a board wording differs, change the catalogue, not the screen.

Words used below: "poster" is the deep programme hero (`HeroPoster`), "pool" is the tone glow (`ToneGlow`), "stage" is the picture box (`MediaStage`). "Calm" means no poster and no motion beyond loading and the success tick.

## 2. One section per work id

### A-kit (Wave A: A1 to A15)

Boards: `MobileKit` (the look). Routes: `/kit` (dev only), the four tab bars (`app/*/_layout.tsx`). Commits: 5d15b03f4, 98ae80564, c59f8b930, bcbf66fc8, 9aa7f470f and review fixes.
Compare this:

- [ ] Every kit piece against `MobileKit.png`, in light, dark and Arabic: `Rise`, `CountUp`, `ProgressRing`, `SpeedBars`, `SuccessTick`, `CodeField` and `CodeDisplay`, `ExternalMark`, `MediaStage` with `GlassTag` and `Sticker`, `PhotoCard`, `StripeRow`, `StoryRing`, `LivePulse` and `LiveChip`, `IllustrationPanel`, `HeroPoster`, `ToneGlow`, `ProductLockup`, faces and `AvatarGroup`.
- [ ] The poster ground. There is no poster token, so it is the programme tone at 45 percent over night. Check its depth in light and dark for each of the five programme tones.
- [ ] The chip rows: the selected `ChoiceChip` now looks like an accent tint plus a check, for every caller. Confirm that is the board's selected chip.
- [ ] Press and disabled states (0.97 spring, 50 percent opacity with a reason) against the states frame.
- [ ] Face ring radius against the squircle, and the 24, 32, 40, 64 sizes.
- [ ] Tab bar order for coach (Today, Roster, Notes, Plans, Me) and staff (Today, Inbox, Athletes, Incidents, Me). The staff Desk tab keeps its front-desk gate: its position needs the `MobileStaffDesk` board.
- [ ] The glass tag on a picture, with reduce transparency on and off.

Not built because: the four lockups are the wordmark alone (the lockup art is not in the brand package); the athlete character branch of the face waits for the build lane (P3).

### B-signin (B1, B2)

Boards: `MobileArrivalSignIn`. Routes: `welcome.tsx`, `find-academy.tsx`, `sign-in.tsx`, `phone-sign-in.tsx`, `magic-link.tsx`, `forgot-password.tsx`, `verify-email.tsx`. Commit b2ce4a24f and the review fix f9a18d298. High risk: sign-in and sessions.
Compare this:

- [ ] Frame 1 welcome carousel: it uses a tone pool, not a poster. Check against the board.
- [ ] Frame 2 language sheet.
- [ ] Frames 3, 4, 6 find academy (search, empty, loading) and the academy row: the city is not shown.
- [ ] Frames 7, 8 email sign-in and error; 9 phone in Arabic; 10, 11 code and wrong code (typed codes use `CodeField`: digit rhythm, caret, one shake).
- [ ] Frames 12, 13, 14 magic link, forgot password, verify email; 15 passkey prompt; 16 offline.
- [ ] The frame around the form (`AuthFrame`) is deliberately calm: no poster, no loop.

Not built because: find academy frame 5 (enter a code) was not built; the academy city and logo in search results need a server field the map flagged to check.

### B-security (B5)

Boards: `MobileArrivalSecurity`. Routes: `security/index`, `security/passkeys.tsx`, `security/add-passkey.tsx`, `security/two-factor.tsx`, `security/required.tsx`, `security/identity-checks.tsx`, `account-deletion.tsx`, `suspended.tsx`. Commit 71c8d4ee2. Calm. High risk: sessions, account deletion.
Compare this:

- [ ] Frame 1 security home: the layout of the home, the device rows and the deletion rows were derived without the board.
- [ ] Frames 2, 3, 15 passkeys and add; 14 offline.
- [ ] Frames 4, 5 two-step and backup codes; 6, 16 the required gate.
- [ ] Frames 7, 8 identity checks, the hand-over to UAE PASS with the external mark.
- [ ] Frames 9, 10 delete account (calm wording, one error line); 11 suspended; 12, 13 loading and error.
- [ ] Device names are coarse on purpose; sign out one device and sign out all others.

Not built because: nothing named missing. Layouts are the only risk.

### B-invite (B3)

Boards: `MobileArrivalInvite`. Routes: `have-invite.tsx`, `join/[token].tsx`, `consent.tsx`, `onboarding.tsx`, `notifications/push.tsx`, `enrollment/index.tsx`, `enrollment/offer/[id].tsx`. Commits 5f74fcfae, 636325144. High risk: consent.
Compare this:

- [ ] Frames 1, 14, 15 have an invite (code, offline, not found); 2, 3 link opening; 4 accept sheet.
- [ ] Frames 5 to 7 consent and terms: built on the analytics consent, two equal choices, nothing pre-chosen. The board may show a terms and privacy step the server does not record.
- [ ] Frame 8 about you; 9, 10 the push reason and the system question; 11 ready (the arrival journey).
- [ ] Frame 12 expired; 13 registration not accepted and the academy's declined note.
- [ ] Arabic and the saving states of the consent frames.

Not built because: frame 16 (staff invite) was not built; expired and unknown invites share one state (the server does not tell them apart); no terms or privacy acceptance is recorded by the server for this flow.

### B-switch (B6)

Boards: `MobileArrivalSwitch`. Routes: `switch-academy.tsx`, `switch-profile.tsx`, `switch-scope.tsx`, `settings.tsx`, `academorix-id/index.tsx`, `academorix-id/[linkId].tsx`. Commit 278e9f9cb.
Compare this:

- [ ] Frames 1, 2 switch academy; 3 switch profile; 7 scope sheet.
- [ ] Frames 4 to 6 the three homes after switching.
- [ ] Frames 8, 9, 10 settings (one security row), language, appearance presets and text size.
- [ ] Frames 11, 12 Academorix ID cards and one link.
- [ ] Frames 13 to 16 (failure, offline, unsent work): these are only the existing guards, so compare their look and words.

Not built because: no live text-size preview on frame 10; the map asks whether text size is a device or a stored setting.

### B-home (B7)

Boards: `MobileFamilyHome`. Routes: `family/(home)/index.tsx`, `announcements.tsx`, `components/marketing` offer card. Commit fa0dc2eff.
Compare this:

- [ ] Frames 1, 2 Home poster, stories row, child cards with the ring and the count; 10 to 12, 16 refresh, loading, error, offline, Arabic; 13, 14 swimming.
- [ ] Frames 5, 6 this week, pickup today, payment nudge; 7, 15 announcements list.
- [ ] Frame 8 in-app offer card; 9 first child empty state.
- [ ] Frame 4 (the bell) is B-notifications.

Not built because: frame 3 (switch child sheet) not built; the live pulse and "on now" chip on frame 1 not built (needs one server call that says a session is on now); announcement and offer pictures wait for server fields (announcement `pictureUrl`, a family offers read).

### B-child (B8)

Boards: `MobileFamilyChild`. Routes: `players/[id].tsx` (header part), `teams/[id].tsx`, `checklist/[athleteId].tsx`, `contact-preferences/[athleteId].tsx`. Commit fd41c2a77.
Compare this:

- [ ] Frames 1, 4, 5, 7 to 9 child profile: poster, attendance ring, coaches, scrolled state, states, Arabic; 10 swimming.
- [ ] Frames 2, 11 team page.
- [ ] Frame 3 checklist (calm).
- [ ] Frame 6 contact preferences.
- [ ] The coaches row: one read per enrolment, so a slow load may show rows arriving one by one.

Not built because: no venue picture on the team page (the component takes an optional `venueImageUrl`, but the server has no facility photo field). The player card part of the screen is C-card.

### B-household (B9)

Boards: `MobileFamilyHousehold` (no notes file). Routes: `family/(family)/family.tsx`, `enrollment/register.tsx`. Commit 5a8e10d8d.
Compare this:

- [ ] Frames 1, 8, 9 Family tab poster, children and guardians; 7 empty.
- [ ] Frame 2 add a child sheet.
- [ ] Frames 3, 4 guest and trial invite answer: built (`InviteAnswer`) but mounted nowhere, so check it in a unit render or the dev build only.
- [ ] Frames 5, 6 quote permission and turning it off: built (`QuotePermission`), mounted nowhere.
- [ ] The two new optional props on the Me screen (`lead`, `householdFirst`).

Not built because: no server read or write for a guest invite kind, a family trial invite, a "may we quote you" consent or a `useMyFamilyInvites` hook. Board notes for this board were never written, so only the captions guided it.

### B-schedule (B10)

Boards: `MobileFamilySchedule`. Routes: `family/(schedule)/schedule.tsx`, `events/[id].tsx`, `rsvp-reason.tsx`, `calendar-subscribe.tsx`. Commit 5a00b48bb.
Compare this:

- [ ] Frames 1, 9 to 14 agenda, month view, empty, error, Arabic, loading, offline.
- [ ] Frames 2, 5, 6, 16 event detail (open day, session, gala, Arabic): open day and gala share one layout, so check whether the board differs.
- [ ] Frames 3, 15 RSVP reason and the saved state (a failed write now keeps the sheet open with the reason intact).
- [ ] Frames 4, 7 calendar links; 8 directions with the external mark.

Not built because: no venue thumbnail or event hero picture and no event host on the server read.

### B-safety-a (B11, part 1)

Boards: `MobileSafetyPickup`, `MobileSafetyMedical`. Routes: `safety/index.tsx`, `safety/pickup/[athleteId].tsx`, `safety/pickup-person.tsx`, `safety/code.tsx`, `safety/verify/[eventId].tsx`, `safety/tracker/[athleteId].tsx`, `safety/medical/[athleteId].tsx`, `safety/medical-edit.tsx`, `safety/consents/[athleteId].tsx`, `safety/access/[athleteId].tsx`, `safety/session/[eventId].tsx`, `front-desk/gate.tsx`. Commit a9ff34bbb, review e0a79abeb. Calm, special category.
Compare this:

- [ ] Pickup frames 1 to 8, 11 to 16: safety home, people list and add, code and cancel (shown code is a calm `CodeDisplay`), coach release scan, match, confirmed, expired, tracker.
- [ ] Medical frames 1, 2, 12 to 16 guardian card and edit; 3 consents; 4 access log; 5 to 7 coach inside and outside the window.
- [ ] Pickup frame 10 gate taps: the result shows no holder name or photo.
- [ ] No poster or motion anywhere; the typed pickup code is a calm `CodeField`.

Not built because: pickup frame 9 (gate pass) belongs to the wallet pass work (see C-wallet-pass); session staff rows have no user id (no official photo), and child reads carry no sport key (no programme tone).

### B-safety-b (B11, part 2)

Boards: `MobileSafetyIncidents`, `MobileSafetyConcern`, `MobileSafetyDocuments`. Routes: `safety/report-incident.tsx`, `safety/incidents.tsx`, `safety/incident/[id].tsx`, `safety/concern.tsx`, `safety/alerts.tsx`, `safety/roll-call/[id].tsx`, `cases/index.tsx`, `cases/[id].tsx`, `documents/index.tsx`, `documents/sign/[id].tsx`, `documents/new.tsx`, `forms/[key].tsx`. Commit 08a57ea8d. Calm, special category.
Compare this:

- [ ] Incidents frames 1 to 6 report in four steps; 8, 9, 12 to 14, 16 guardian reports, detail, sign-off; 10 return to play.
- [ ] Concern frames 1 to 3, 14 to 16; 5, 6, 12, 13 the lead's cases; 7 alerts; 8 emergency notice; 9 roll-call; 10, 11 read-only and suspended.
- [ ] Documents frames 1, 10 to 13 list and states; 2 form; 3 to 5, 16 read, sign, signed copy, Arabic; 6, 7, 9 add and scan.
- [ ] After signing, the screen now shows a Done tick instead of going back: check it against the board.
- [ ] The concern send button is the accent, not the danger red: check.

Not built because: no offline draft store or document queue (incidents frame 15, documents frames 14, 15); no per-visit guest waiver field (documents frame 8). Lock screen frames (incidents 7, concern 4) are system and wording is the server's.

### B-payments (B13)

Boards: `MobileMoneyPayments`. Routes: `family/(payments)/payments.tsx`, `invoices/[id].tsx`, `pay/[invoiceId].tsx`, `pay-split.tsx`, `packs.tsx`, `refund/[orderId].tsx`, `components/family/membership-actions.tsx`. Commits 9504268a4, 7129436fb. High risk: money.
Compare this:

- [ ] Frames 1, 10, 11, 13, 15 Payments tab poster and states (the poster opens the overdue invoice).
- [ ] Frames 2, 3 invoice and before you pay; 4, 5, 12, 16 pay sheet, paying, failed (inline callout), Arabic.
- [ ] Frame 6 receipt: the sheet now ends on a receipt with a Done button instead of going back.
- [ ] Frame 7 pause a plan: a bottom sheet now, not two alerts.
- [ ] Frames 8 split payment; 9 plans and packs; 14 refund progress.
- [ ] No amount animates or counts.

Not built because: refund frame 14 has no "approved" status field and no VAT-returned preview before approval (server).

### B-methods (B14)

Boards: `MobileMoneyMethods`. Routes: `payment-methods/index.tsx`, `payment-methods/new.tsx`, `wallet.tsx`, `enrollment/offer/[id].tsx`, `enrollment/register.tsx`, `enrollment/index.tsx`, `extras/[id].tsx`. Commits 7e0400ce4, 3a1ebabb1. High risk: money.
Compare this:

- [ ] Frames 1, 10 to 13, 15 methods list and states; 2, 14, 16 add a card and a refused card (no provider text shown).
- [ ] Frame 3 wallet and credit; 5, 6 enrolment offer and accepted; 7, 8 registration and declined; 9 extra session.
- [ ] One expiry date on the expired callout and the card pills.
- [ ] The card fields stay the provider's secure field: check how the board frames them.

Not built because: frame 4 (check-in pass) was left for the wallet pass work.

### B-notifications (B12)

Boards: `MobileCommsNotifications`. Routes: `notifications/index.tsx`, `notifications/preferences.tsx`, `notifications/push.tsx`. Commits bddff2cee, 636325144.
Compare this:

- [ ] Frames 1, 10 to 14, 16 inbox rows with the programme stripe, bold unread title, states, swipe.
- [ ] Frames 3, 4, 7, 9, 15 preferences matrix, offers and news, quiet hours, what we send, coach.
- [ ] Frames 5, 6 reason first and the system prompt (push banner).
- [ ] Unread count and day grouping: derived without the board. Check whether the board groups by day or counts up.
- [ ] Only the first rows fade in.

Not built because: no unread count-up and no day grouping (needs the board); notifications carry no sport, so a stripe shows only when the server sends `data.sportKey`. Frame 8 (lock screen) is the server's text.

### B-characters (B4)

Boards: `MobileArrivalCharacter`, `AthleteCharactersPhone` (no notes file). Routes: `avatar.tsx`, `players/[id].tsx` (card photo), `safety/consents/[athleteId].tsx`. Commits cf4f6df94, fa1b3a030. GATED. High risk: consent.
Compare this:

- [ ] Card photo consent panel, frames 13 to 15 (agree, added, withdraw): the live part. Check the withdraw words against what the server really does.
- [ ] The avatar builder restyle (the live parametric builder).
- [ ] Picker pieces (gallery, filtered, second child, Arabic): mounted nowhere, `CHARACTER_PICKER_AVAILABLE = false`, so look at them in a unit render only.
- [ ] Frames 3, 4 initials and preview on the card.

Not built because: no `character` field, no asset map, no `Face` props and no arrival step until the build lane delivers P3; frame 2 (trim colours) not built, trim colour is not stored.

### C-card (C1)

Boards: `MobileFamilyPlayerCard`. Routes: `players/[id].tsx`, `player-card/award-special.tsx`, `components/player-card/share-card-button.tsx`. Commits 8c1bb2422, fa1b3a030.
Compare this:

- [ ] Frames 1, 2, 11 to 16 card front, flip back, states.
- [ ] Frames 3 to 5 swimming and under-10 cards; 6 the card with the agreed photo.
- [ ] Frame 7 special award sheet; 8 trophy shelf; 9 share picture (first name only, Showcase lockup, wordmark fallback).
- [ ] Card figures use the tier ink colour and are not counted up; the back's bars fill once. Check the board.

Not built because: the card keeps the drawn avatar until the character field exists (P3); frame 10 (wallet pass preview) is in C-wallet-pass; trophy certificates as files need a server check.

### C-progress (C2)

Boards: `MobileFamilyProgress`. Routes: `family/(progress)/progress.tsx`, `development/[athleteId].tsx`, `development/gradings/*`, `development/skills/*`, `goals/*`, `footbar/*`. Commit f150f9a48, review 1fe7840c2.
Compare this:

- [ ] Frames 1, 2, 12 to 16 Progress tab poster, ring, states.
- [ ] Frames 3, 4 skills and gradings; 5, 6 challenge film and result (consent gate and sound-off wording kept).
- [ ] Frames 7, 8 goals: a goal with numbers hidden gives no figure, not even to a screen reader.
- [ ] Frames 9 to 11 Footbar (module is off in production, so test with the flag on).
- [ ] The shared attendance panel, skills link and Footbar card now take a programme tone: check them on the athlete screens too.

Not built because: nothing named missing.

### C-sessions (C3)

Boards: `MobileFamilyScheduleSessions`. Routes: `private-sessions/*`, `competition/*`. Commit 7ea0ebd0b.
Compare this:

- [ ] Frames 1 to 5, 11, 12 private sessions poster, rows, accept-and-pay price card (plain integer money, Pay lockup once).
- [ ] Frames 6 to 10 fixtures, match report, results, table; fixture detail.
- [ ] Ladders were not restyled (they name other players by design): check the board.

Not built because: no family-facing match report fields and no team crest; private coach views carry no user id, so no official photo.

### C-messages (C4)

Boards: `MobileCommsMessages`. Routes: `messages/index.tsx`, `messages/[id].tsx`, `messages/new.tsx`. Commit 768787437.
Compare this:

- [ ] Frames 1, 8 to 10, 12 to 14 inbox, states, coach inbox, search.
- [ ] Frames 2 to 7, 11, 15 thread, new message, attachments, actions, report, hidden, offline, details.
- [ ] Thread details is an in-place expander, and the report is inline (no new route): check against the board's own sheet.
- [ ] Staff cannot delete; families hide for themselves only.

Not built because: no unhide hook (the hidden state cannot be undone in the app); the thread audience has no sport key, so the stripe takes the accent. Frame 16 (lock screen) is the server's text.

### C-community (C5)

Boards: `MobileCommsCommunity`, `MobileCommsCommunityStates`. Routes: `community/index.tsx`, `community/[id].tsx`, `community/comments.tsx`, `community/reactions.tsx`, `community/compose.tsx`, `community/live/[id].tsx`, `community/report.tsx`, `community/rules.tsx`, `community/blocked.tsx`, `community/decide.tsx`. Commit f50018021.
Compare this:

- [ ] Community frames 1 to 4 feed poster, stripe post cards, carousel, clip post.
- [ ] Frames 5 to 7 post, comments, reactions (counts only, no names).
- [ ] Frame 8 write a post; 10 live match (live pulse, one loop); 11 report; 12 rules.
- [ ] States frames 1 to 7 blocked, waiting for a moderator, others; 8 to 12 Arabic.
- [ ] The post card body no longer opens the post, only the header row does: check that is the board's tap.

Not built because: spaces and space photo albums (frame 9), pinned and poster posts (frame 4), blocked member names and live cover and score have no server fields.

### C-assistant (C11)

Boards: `MobileCommsAssistant`. Routes: `components/ai/chat` (from the tab accessory), `ai/permissions.tsx`, `ai/connect.tsx`, `ai/connected-apps.tsx`, `ai/usage.tsx`, `help/index.tsx`, `help/chat.tsx`. Commits 49631f120, 7c1d09947.
Compare this:

- [ ] Frames 1 to 6, 13 to 16 poster, ready, cited answer, blocks, approval, thinking, states, coach.
- [ ] Frames 7 to 10 permissions, connect, connected apps, usage.
- [ ] Frames 11, 12 help and help chat.
- [ ] The AI look is brand lime with slanted speed bars only (no purple, no sparkles).
- [ ] Under 18 athletes get no sheet; the off state follows the server flag.

Not built because: no server field for "permissions chosen yet", so frame 1 (first use) has no distinct state of its own.

### C-athlete (C12)

Boards: `MobileAthleteHome`, `MobileAthleteProgress`. Routes: `athlete/(home)/index.tsx`, `athlete/(schedule)/schedule.tsx`, `athlete/(goals)/*`, `athlete/(progress)/progress.tsx`, `athlete/(me)/me.tsx`, `goals/new.tsx`, `goals/team.tsx`, `my-role/*`. Commit 0e66f6d0d.
Compare this:

- [ ] Home frames 1, 8 to 12 poster, team cards, states; 2, 14 schedule and session (read-only).
- [ ] Goals frames 3, 4, 13, 15 and Progress frames 1, 2, 11 to 15 posters.
- [ ] Me frames 5, 6, 7, 16 (athlete's face on the programme ring, switch profile, adult athlete, language and look).
- [ ] Progress frames 3, 4, 16 challenge, result, consent gate; 5, 6 goals; 7 Footbar; 8 trophies; 9, 10 My role.
- [ ] Under 18: no payments and no Assistant entry (the server's flags decide).

Not built because: no training streak for the athlete on the server (nothing drawn); the Me face stays the drawn avatar until P3.

### C-stories (C6)

Boards: `MobileCommsStories`, `MobileCommsHighlights`. Routes: `community/story.tsx`, `story/[id].tsx`, `community/player.tsx`, `community/comments.tsx`, `community/share.tsx`, `community/report.tsx`, `stories/drafts.tsx`, `match/highlights-queue.tsx`. Commits 4bc29ba71, a2e9773fd. Always dark.
Compare this:

- [ ] Stories frame 1 ring states; 2 to 5, 13 to 16 viewer (tap zones, no auto-advance, view count for the author, names never shown).
- [ ] Reactions only where the server allows; report only where allowed (frame 12).
- [ ] Highlights frames 1 to 3, 8, 11 to 15 clip feed and states; 4 comments; 5 send to a thread; 7 details; 16 report.
- [ ] Story drafts, share sheet and the highlights queue (frame 10 waiting for a moderator).
- [ ] The story tray uses the kit ring (unseen, seen, live, own).

Not built because: stickers and add a picture or share to a space (stories frames 9 to 11), saved clips (highlights frame 6) and the highlight to post hand-off (frame 9) have no hooks; stories frame 7 (paused on hold) is not built because the viewer does not auto-advance by design. Who may post a story or clip is an owner question.

### C-coach-today (C13)

Boards: `MobileCoachToday`. Routes: `coach/(today)/index.tsx`, `coach/(today)/schedule.tsx`, `events/[id].tsx`, `attendance/[eventId].tsx`, `safety/session/[eventId].tsx`, `messages/new.tsx`. Commit e20e59301.
Compare this:

- [ ] Frames 1, 11 to 15 Today poster, stat counts, session rows, states; 2 schedule.
- [ ] Frames 3, 4 session card and RSVP reasons (the event card for coaches).
- [ ] Frames 5, 6, 16 register tiles as switches, late arrival, register sent. After a submit the screen shows a sent view with Done.
- [ ] Late and Excused are visible buttons under each tile: derived without the board, check against the late arrival frame.
- [ ] Frames 7, 8 medical card in and outside the window (calm, never cached); 10 quick message.

Not built because: no arrival time on a register mark, and no session picture or host for coaches (server).

### C-coach-roster (C14)

Boards: `MobileCoachRoster`. Routes: `coach/(roster)/roster.tsx`, `players/[id].tsx`, `medical/[athleteId].tsx`, `teams/[id].tsx`, `coach/(notes)/notes.tsx`, `coach/(plans)/plans.tsx`, `coach/(me)/me.tsx`. Commit 22b64c575.
Compare this:

- [ ] Frames 1, 10 to 14, 16 roster poster, team rows and states.
- [ ] Frames 2, 3, 15 one player, status words, clearance expiring (health status is words only, never kept offline).
- [ ] Frames 4, 5 team detail, availability; 6, 7 notes feed with stripes.
- [ ] Frame 8 plans with the Studio lockup (the wordmark fallback shows).
- [ ] Frame 9 Me with the official photo.

Not built because: notes carry no sport key, so the stripe comes from the coach's own teams.

### C-coach-match (C15, part 1)

Boards: `MobileCoachMatch`. Routes: `match/[fixtureId]/mode.tsx`, `match/[fixtureId]/live.tsx`, `match/[fixtureId]/highlights.tsx`, `match/[fixtureId]/summary.tsx`, `match/[fixtureId]/video-results.tsx`, `match/[fixtureId]/video-summary.tsx`, `match/highlights-queue.tsx`, `studio/lineup/[id].tsx`, `competition/table/[competitionId].tsx`. Commit fe9b42446.
Compare this:

- [ ] Frames 1 to 5, 12 to 16 mode, line-up, live scoring pads, goal, options, states (live scores do not count up).
- [ ] Frames 6, 7 highlights queue and confirm a number (only roster players with video consent are offered, with a count of those left out).
- [ ] Frames 8 to 10 match summary, video results, video summary; 11 table.
- [ ] Line-up detail.

Not built because: nothing named missing; the live view and match report carry no sport key, so the accent tone shows.

### C-coach-dev (C15, part 2)

Boards: `MobileCoachDevelopment`. Routes: `assess.tsx`, `tests/index.tsx`, `tests/[teamId].tsx`, `development/skills/*`, `development/gradings/*`, `goals/team.tsx`, `goals/new.tsx`, `goals/[id].tsx`. Commits d39ce0b31, f84b29e87, 9fd550536. Special category adjacency.
Compare this:

- [ ] Frames 1 to 3, 12 to 15 assessment sheet; 16 the card suggestion queue (Approve and Reject only where the server allows; Reject asks for a reason).
- [ ] Frames 4, 5 tests (approved suggestions stay listed until the card moves; a line says they apply in the next saved assessment).
- [ ] Frames 6, 7 skill result and new challenge; 8 gradings.
- [ ] Frames 9 to 11 team goals, add, check-in.
- [ ] The shared goal sheets and option cards also changed for athletes and guardians (heads and press scale).

Not built because: no hook to send an assessment to a family, so the share frames are not built; no clip thumbnail on skill review.

### C-staff-today (C16)

Boards: `MobileStaffToday`. Routes: `staff/(today)/index.tsx`, `staff/(inbox)/*`, `staff/(inbox)/expense/[id].tsx`, `staff/(athletes)/*`, `staff/(incidents)/*`. Commits 40e4effff, 1483577df, 0a21988c5. High risk: money.
Compare this:

- [ ] Frames 1, 2, 9 to 13 Today poster, counted tiles, states.
- [ ] Frames 3 to 5, 15 inbox rows, approval sheet, approved (settled) state.
- [ ] Frame 6 expense with receipt (a file reference through a short signed link).
- [ ] Frames 7, 8 athletes list and one athlete; 16 incidents by role.
- [ ] The tab bar: Today, Inbox, Athletes, Incidents, Me, with the Desk tab only for the front-desk grant.

Not built because: frame 14 (duplicate expense alert) needs a duplicate field the server lacks; swipe to decide was not built; approvals carry no sport, so the stripe is the accent.

### C-staff-desk (C17)

Boards: `MobileStaffDesk`. Routes: `staff/(desk)/index.tsx`, `front-desk/gate.tsx`, `front-desk/visitors.tsx`, `front-desk/credentials.tsx`, `staff/(desk)/walk-in.tsx`, `staff/(desk)/payment.tsx`, `staff/(desk)/pickup.tsx`, `components/commerce/pay-link-button.tsx`. Commits c1534d6b5, 1483577df, 0765e0a71. High risk: money.
Compare this:

- [ ] Frames 1, 11 to 15 desk home, poster, counted tiles, states.
- [ ] Frame 2 scan and look-up; 3 visitors; 4 credentials.
- [ ] Frame 5 walk-in; 6 take payment; 9 receipt (shown in place of the invoice list after a record). Take payment is disabled offline.
- [ ] Frame 10 slide to release: it is a calm pickup release with a calm code field.
- [ ] Frame 16 pay link or QR (the link is never shown as text and clears on Hide).
- [ ] Where the Desk tab sits in the staff bar.

Not built because: frames 7, 8 (Tap to Pay on iPhone) need Apple's entitlement, a native module and an API that does not exist.

### C-staff-me (C18)

Boards: `MobileStaffMe`. Routes: `staff/(me)/me.tsx`, `official-photo.tsx`, `staff/(inbox)/expense/[id].tsx`. Commits b6642e2d4, 0a21988c5.
Compare this:

- [ ] Frames 1 to 5, 12 to 15 the official photo flow (stage, steps, withdraw) and Me.
- [ ] The expense claims block (matched by submitter name, only with the view permission): check its place against frame 16.
- [ ] Frame 6 "where my photo shows": built props-driven, not mounted.
- [ ] Frames 7 to 11, 16 credentials, tasks, checklist, my week, empty, payslips: built props-driven, not mounted, so check in a unit render only. The payslip copy says only part of the number is shown.
- [ ] Me screen has a new optional `afterProfile` slot.

Not built because: no self reads for payslips, credentials, tasks and shifts; no website consent field for staff; no submitter id on expenses.

### C-shop (C7)

Boards: `MobileFamilyShop`. Routes: `shop/index`, `shop/collection/[id]`, `shop/product/[id]`, `shop/basket`, `packs.tsx`. Commit 9db8592f8. GATED.
Compare this:

- [ ] Frames 1, 9 to 12 shop home and states; 2 collection; 3 product; 4 kit pack; 5 kit prompt after registration: props-driven, the routes show the not-open-yet state, so compare via a unit render.
- [ ] Frames 6 to 8 basket: live, in memory only, totals from the server quote, nothing animates. Pay lockup shows once (wordmark fallback).
- [ ] The boards' "Coming" marks are stale (design lane, 16 Nov): the shop is live at launch.

Not built because: no family catalogue read (products, collections, pictures, sizes, sold-out, kit packs) and no "this child's team needs this kit" signal. The basket is empty on a real device.

### C-shop-orders (C8)

Boards: `MobileFamilyShopOrders`. Routes: `shop/checkout`, `orders/index.tsx`, `orders/[id].tsx`, `return/[orderId].tsx`, `refund/[orderId].tsx`. Commits bf8abe46d, 47e15dcaf. High risk: money.
Compare this:

- [ ] Frames 1 to 3 check-out, pay sheet, placed.
- [ ] Frames 4, 10, 11 orders list; 5, 6, 9 one order and the collection code pieces.
- [ ] Frame 7 return sheet; 8 refund.
- [ ] Product pictures on order lines: shown as stages with a tone ground.

Not built because: no collection points read (frame 1 collection point and handover person), no collection code or collected date on the order (the collection piece is mounted with nothing), no product pictures on order lines, no programme per order. The only order-placing write is the admin endpoint, so a family refusal shows the failure toast.

### C-wallet-pass (C9)

Boards: `MobileFamilyWalletPass`, plus `MobileSafetyPickup` frame 9, `MobileMoneyMethods` frame 4, `MobileFamilyPlayerCard` frame 10. Routes: the Add to Wallet entry on `players/[id].tsx`, the pass sheet, check-in and gate pass rows. Commits f887f96a8, 47e15dcaf. Adjacent to children's identity.
Compare this:

- [ ] Frames 1, 6, 10, 14 add from the child profile (second guardian, second child).
- [ ] The pass facts: first name, drawn character, programme, valid-until, academy. No surname, photo, birth date or medical data.
- [ ] Frame 7 Android in-app pass, 8 Google pass (the server's Google link or the in-app code).
- [ ] Check-in and gate pass rows (the board frames for those in the three boards above).
- [ ] The iOS hand-off: the `.pkpass` goes to the share sheet, not a PassKit sheet drawn by the app.

Not built because: frames 9, 11, 12, 16 (remove, new phone, ended, stopped) have no "pass not valid" reason from the server; no `validUntil` on the pass; "already added on this phone" needs a native module decision; the OS sheets (frames 2 to 5, 13, 15) are not drawn. The server prints the child's last name on the pass today, against the first-name-only design rule: owed to the server lane.

### C-wallet-tickets (C10)

Boards: `MobileWalletTickets`. Routes: none (mounted nowhere). Components: `components/wallet/ticket-*`, `components/staff/me-id-*`, `components/shop/loyalty-*`. Commit 15746f64e. GATED.
Compare this:

- [ ] Frames 1 to 6, 14 to 16 trial and event tickets, face, back, used and cancelled (props-driven).
- [ ] Frames 7 to 9 staff ID and the gate display (approved official photo or the drawn character only).
- [ ] Frames 10 to 13 shop loyalty card (the reward-ready flag is the server's).
- [ ] Ticket facts never show a child's surname, photo, birth date or medical text.
- [ ] Use a unit render or the dev build, because nothing reaches them from a route.

Not built because: no ticket pass kind (admits, used, cancelled, door code), no staff ID pass kind, no loyalty contract (stamps, points, redeem).

## 3. Frames never built

| Board | Frame | Reason |
| --- | --- | --- |
| MobileArrivalSignIn | 5 find academy by code | Not built on the box; map asked the build lane about the city and logo in results |
| MobileArrivalInvite | 16 staff invite | Not built |
| MobileArrivalInvite | 5 to 7 terms and privacy | Built on the analytics consent only; the server records no terms acceptance |
| MobileArrivalSwitch | 10 live text-size preview | Not built; unclear whether text size is stored |
| MobileArrivalCharacter | 2 trim colours | Trim colour is not stored |
| MobileArrivalCharacter, AthleteCharactersPhone | picker, first-run step, gallery | Built, gated off: no `character` field or asset map (P3) |
| MobileFamilyHome | 3 switch child sheet | Not built |
| MobileFamilyHome | live "on now" chip | No server call for "session is on now" |
| MobileFamilyHome | 5 to 8, 15 announcement and offer pictures | No picture field on announcements or offers |
| MobileFamilyChild | 2, 11 venue picture | No facility photo field |
| MobileFamilyHousehold | 3, 4 guest and trial invite | Built, mounted nowhere: no server read or write |
| MobileFamilyHousehold | 5, 6 quote permission | Built, mounted nowhere: no consent kind |
| MobileFamilySchedule | event picture, host, venue thumbnail | No server fields |
| MobileSafetyPickup | 9 gate pass | Moved to the wallet pass work |
| MobileSafetyIncidents | 15 offline draft | No offline draft store |
| MobileSafetyDocuments | 14, 15 offline queue; 8 guest waiver | No queue; no per-visit waiver field |
| MobileMoneyPayments | 14 refund approved status and VAT returned | No such fields on the family read |
| MobileMoneyMethods | 4 check-in pass | Moved to the wallet pass work |
| MobileCommsNotifications | unread count-up, day grouping | Derived without the board, not built |
| MobileFamilyPlayerCard | 10 wallet pass preview | Moved to the wallet pass work |
| MobileFamilyScheduleSessions | match report, team crest | No family-facing fields |
| MobileCommsMessages | unhide | No unhide hook |
| MobileCommsCommunity | 4 pinned and poster posts; 9 spaces and albums | No server fields |
| MobileCommsCommunityStates | blocked member names; live cover and score | No server fields |
| MobileCommsAssistant | 1 first use state | No "permissions chosen yet" field |
| MobileAthleteHome | training streak | No athlete streak on the server |
| MobileCommsStories | 7 paused on hold | By design, no auto-advance |
| MobileCommsStories | 9 to 11 pick, sticker, share to a space | No sticker or direct post hooks |
| MobileCommsHighlights | 6 saved clips; 9 post a Studio clip | No hook; no highlight to post hand-off |
| MobileCoachToday | arrival time on a mark | No field on a register mark |
| MobileCoachDevelopment | share frames (12 to 15 share); clip thumbnail | No hook to send an assessment to a family |
| MobileStaffToday | 14 duplicate expense alert; swipe to decide | No duplicate field; not built |
| MobileStaffDesk | 7, 8 Tap to Pay set-up and tap | Needs Apple entitlement, native module and an API |
| MobileStaffMe | 6, 7, 8, 9, 10, 11, 16 | Built, not mounted: no self reads for tasks, checklist, shifts, credentials, payslips, website consent |
| MobileFamilyShop | 1 to 5 home, collection, product, kit pack, kit prompt | Gated: no family catalogue read |
| MobileFamilyShopOrders | 1 collection point; 5, 6, 9 collection code | No collection points or code on the order |
| MobileFamilyWalletPass | 2 to 5, 13, 15 system sheet and lock screen | System, not drawn by the app |
| MobileFamilyWalletPass | 9, 11, 12, 16 not valid reasons | No reason field on the pass |
| MobileFamilyWalletPass | 1, 6, 10, 14 "already added" | Needs a native module decision |
| MobileWalletTickets | 1 to 16 | Built props-driven, mounted nowhere: no ticket, staff ID or loyalty contract |
| Lock screens (incident 7, concern 4, notifications 8, messages 16) | all | System text from the server; check that no push names a child |

## 4. Things that need a device, not a board

These cannot be judged from a picture or a simulator. Test them on a real phone and note the result.

- [ ] Wallet share sheet on a real iPhone: Add to Wallet hands the `.pkpass` to the share sheet (messages, mail and AirDrop are excluded, the cache file is deleted afterwards). Confirm the pass opens in Wallet. Is that hand-off acceptable (owner item)?
- [ ] Wallet on Android: the server's Google link opens, and the in-app code shows.
- [ ] Face ID and Touch ID: the money confirm (pay sheet, desk payment) and passkey add.
- [ ] The Stripe payment sheet and the provider's secure card field: opens, fails, refuses, and that no provider text leaks into the app's refusal callout.
- [ ] Push permission: the reason screen first, then the system question; allowed, denied and "ask later" paths. Lock screen text names no child.
- [ ] Reduce Motion: nothing loops except the live pulse as a still dot; the settled state shows for every count, ring, bar, code and tick. Reduce Transparency: glass tags become solid chips.
- [ ] RTL mirroring on a device set to Arabic: layouts, arrows, the slanted stripe, the external mark, the speed bars and the ring; codes stay left to right.
- [ ] Largest accessibility text size and VoiceOver or TalkBack: labels on every pressable, ring and bar read as a percent, the code field announcements.
- [ ] Camera, scanner and gallery pickers: card photo, official photo, receipt, document scan, pickup QR scan. Always dark screens stay dark in a light device theme.
- [ ] Offline and slow network: the offline banners, the register queue, the check-out attempt key (no duplicate order), pay link disabled offline.
- [ ] Haptics on confirmations (sign, pay, release, approve).
- [ ] Notifications settings: quiet hours against the device's own Do Not Disturb.
- [ ] Children's pictures on the disk image cache: story pictures are kept out of it; feed, shared, immersive and moderation pictures still use it. Owner decision pending: should those be kept out too?
- [ ] Tap to Pay on iPhone: not built; it needs Apple's entitlement and the owner's acceptance.
