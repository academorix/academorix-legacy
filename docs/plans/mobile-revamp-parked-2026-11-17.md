QUEUE: 7 ready steps
## QUEUE (ready steps, in order; first item first; a check's findings go to the top)
Check state: `8b49788` PASSED (4 notes: 1 fixed, 2 accepted, 3 build lane, 4 = step 1 below). No check request open.
1. [lint] pay-split.tsx:114 set-state-in-effect warning: derive the wallet/method defaults without setting state in an effect (money screen: behaviour must stay identical).
2. [tests] live-pulse-claim.test.ts: add claim 1,2,3, release 2 (owner stays 3), release 3 (owner 1); add a pure test for the register tile's status mapping (components/coach/register-tile: present/absent/late/excused toggles) and delete the unused components/coach/attendance-toggle.tsx + its test.
3. [feature] coach assessment suggestions: list approved test-result suggestions again (status approved, `from` still equals the card value) with Apply, so closing the sheet without saving does not lose them (components/development/suggestion-queue.tsx).
4. [privacy] story media (components/community/story-tray, community/story.tsx, immersive-item) through MediaStage/ImageSlot with noDiskCache (stories are ephemeral and show children); post card: close the reaction tray from the body too.
5. [docs] a kit guide for what was built: docs/plans or apps/mobile docs: every kit piece (props, when to use, calm rules, motion rules), the calm-screens test, the add-strings script, the dev gallery /kit, the gated-pieces list (props-driven, unmounted) with the server contract each waits for.
6. [feature] desk payment: look the payer up by id (verify a route-param payer against the payer search results) so a crafted link cannot show a made-up name.
7. [tests] unit tests for pure logic added without one: components/ui press helpers, programme-tone edge cases, outcomeOfError (written), passFacts (written): run nothing, only write.
Rules: never push or merge; two builder agents at a time max; commit by explicit path; update this queue after each step; at three steps without a check answer switch to own tests, type/lint, docs.

# Mobile revamp: parked state (17 Nov 2026)

Copy of the PARKED block of the lane hand-over (`.claude/worktrees/handover/mobile-revamp.md`, git-ignored and once reset on the box). Branch `claude/mobile-revamp-5a407b`.

## PARKED (owner's freeze, 17 Nov: the product restructure is the only build work now)
- Branch: `claude/mobile-revamp-5a407b` (worktree `/work/worktrees/mobile-revamp`). Nothing pushed. LAST COMMIT: `373f11d54` (route inventory + Maestro tours regenerated). Working tree CLEAN, no agent or workflow running.
  Full `tsc --noEmit` in apps/mobile: 0 errors at this head; `check-route-inventory`: up to date (201 routes).
- A copy of this block and the commit log is committed in the branch: `docs/plans/mobile-revamp-parked-2026-11-17.md` (this file was reset once on the box; the copy in git is the safe one).
- FINISHED and committed: Wave A (kit); all of Wave B (B-signin, B-security, B-home, B-invite, B-switch, B-child, B-household, B-schedule, B-safety-a, B-safety-b, B-payments, B-methods, B-notifications, B-characters (gated, P3));
  Wave C: C-progress, C-card, C-sessions, C-community, C-messages, C-assistant, C-athlete, C-stories, C-coach-today, C-coach-roster (`22b64c575`).
  Reviewed by a platform-reviewer: kit x2, sign-in + security, safety (calm), money (payments, methods), consent (characters + card). NOT reviewed: B-home, B-invite, B-switch, B-child, B-household, B-schedule, B-notifications, C-progress, C-sessions, C-community, C-messages, C-assistant, C-athlete, C-stories, C-coach-today, C-coach-roster (typechecked and linted only: one review pass per group before check-request).
- HALF-DONE: nothing.
- NOT STARTED: C-coach-match, C-coach-dev, C-staff-today, C-staff-desk, C-staff-me, C-shop, C-wallet-pass, C-shop-orders, C-wallet-tickets (briefs in the session scratchpad `briefs/<id>.md`, generated from the workflow script by `gen.mjs`; see section 7).
- EXACT NEXT STEP when the lane resumes: C-coach-match + C-coach-dev (special-category: reviewer pass after), then C-staff-today + C-staff-desk (money), C-staff-me + C-shop, C-wallet-pass + C-shop-orders (money), C-wallet-tickets; two builders at a time, disjoint files, commit by explicit path; strings via `node apps/mobile/scripts/add-strings.mjs <fragment>`.
  Then reviewer passes for the NOT REVIEWED list, `pnpm --filter @academorix/mobile inventory`, update this file, `lane check-request mobile-revamp` (the check session runs vitest, `pnpm verify`, e2e, review once).
- Open for the owner/build lane: sections 8 and 9.

## STATUS (17 Nov): ALL ITEMS IMPLEMENTED AND REVIEWED; check requested
- Branch `claude/mobile-revamp-5a407b` (worktree `/work/worktrees/mobile-revamp`). Never push or merge. Code head: `f23bbcfad` (then the doc commit). About 80 commits since `d985c686a`.
- Proof here: full `tsc --noEmit` in apps/mobile = 0 errors; `pnpm run lint` in apps/mobile green (oxlint, all check-*.mjs incl. illustrations); route inventory current (207 routes). NOT run (tests last): vitest (many new unit tests exist, never run: rise-delay, code-field, programme-tone, calm-screens, device-name, incident-validation, character, live-pulse-claim, card-back-rows, pass-model, ticket-model, me-id-model, loyalty-model, checkout-attempt, basket-store, motion-tokens, count-up, media-stage-ratio, story-ring-state), `pnpm verify`, e2e, simulator, board comparison.
- Platform-reviewer passes done on every group (kit x2, sign-in+security, safety, money x4, consent x2, coach x2, family, invite/switch/notifications, progress/coach tabs, comms, sessions/staff Me/wallet tickets); every BLOCK fixed (list in the commit log: 'fix(mobile): ... review ...').
- Many items are gated on missing server contracts: built props-driven, mounted nowhere or behind an unavailable state, nothing faked (section 9 list).
- OWED to the server lane (outside apps/mobile; launch-relevant): (1) services/platform/wallet: the Wallet pass memberName is first + LAST name (design rule: first name only); app copy now states what the pass really shows: fix both together; (2) no family place-order endpoint (only the admin POST /commerce/admin/orders needing orders.manage): shop check-out cannot work for families; the family catalogue read is also missing (shop is gated); (3) useCreateInvoicePaymentLink needs gcTime 0 (packages/academorix/api/src/react/commerce.tsx); (4) consent wording mobile.safety.consents.photoOffBody (team photos blurred on withdrawal) is not backed by code; (5) expense view has no submitter id (staff Me claims match by name); (6) ui.md lacks the mobile look text (live pulse loop, tone pools, posters, glass tag on a picture) and a poster-ground token, lockup artwork, P3 character field are asked of the build lane.
- Owner items: the design folder was not on the box: every screen was built without the boards (each item lists what needs the board): compare on the Mac; the .pkpass share-sheet hand-off acceptable?; Tap to Pay on iPhone (Apple entitlement, native module, API).
- NEXT: `lane check-request mobile-revamp` (done when written: wait for PASS or BLOCK from the check session); then fix what it BLOCKs.

## STATUS (17 Nov, all build items IMPLEMENTED; review passes running; then `lane check-request mobile-revamp`)
- Branch `claude/mobile-revamp-5a407b` (worktree `/work/worktrees/mobile-revamp`). Never push or merge. Head after the inventory regeneration: `02f7119e6`. Full `tsc --noEmit` in apps/mobile = 0 errors; route inventory current (207 routes).
- DONE and committed: Wave A, all of Wave B, all of Wave C (C-progress ... C-wallet-tickets). Many items are gated on missing server contracts: built props-driven, mounted nowhere or behind an unavailable state, nothing faked (list: section 9 of this file / the git doc).
- Reviewed by a platform-reviewer and fixed: kit, sign-in + security, safety, money (payments, methods), consent (characters + card), coach match + dev, desk + staff Today, shop + shop orders + wallet pass.
- REVIEWS RUNNING / TO DO when written: family screens (B-home, B-child, B-household, B-schedule), invite + switch + notifications (B-invite, B-switch, B-notifications). Still to review after those: C-progress, C-athlete, C-coach-today, C-coach-roster (progress/coach); C-community, C-messages, C-stories, C-assistant (comms); C-sessions, C-staff-me, C-wallet-tickets. Fix BLOCK findings, commit by explicit path; then `lane check-request mobile-revamp`.
- OWED to the server lane (found in review; outside apps/mobile; launch-relevant): (1) services/platform/wallet/api.ts builds the Wallet pass `memberName` as first + LAST name: a real pass shows the child's surname (the design rule is first name only): fix server and app copy together (app copy now says what the pass really shows); (2) no family place-order endpoint (only POST /commerce/admin/orders, orders.manage): check-out cannot work for families; (3) `useCreateInvoicePaymentLink` needs gcTime 0 (packages/academorix/api/src/react/commerce.tsx); (4) consent wording `mobile.safety.consents.photoOffBody` (team photos blurred on withdrawal) is not backed by code.
- Owner items: design folder not on the box (all screens built without the boards: compare on the Mac); `.pkpass` share-sheet hand-off acceptable?; Tap to Pay (needs Apple entitlement + native module + API).

## STATUS (17 Nov, released by the build box: not frozen; no move window announced; never push or merge; base is red, green-base is fixing it)
- Head after C-staff-today: `40e4effff` (also `f84b29e87` coach-dev review fixes). Wave A, all of Wave B and Wave C items through C-staff-today are DONE and committed (see `git log d985c686a..HEAD --oneline` and the full record in the branch file `docs/plans/mobile-revamp-parked-2026-11-17.md`: this hand-over file keeps being reset by something on the box).
- Reviewed by a platform-reviewer: kit, sign-in + security, safety, money (payments, methods), consent (characters + card), coach match + coach dev (BLOCK fixed: Reject now asks for the required reason). NOT yet reviewed: B-home, B-invite, B-switch, B-child, B-household, B-schedule, B-notifications, C-progress, C-sessions, C-community, C-messages, C-assistant, C-athlete, C-stories, C-coach-today, C-coach-roster, C-staff-today.
- RUNNING when written: C-staff-desk (money) and C-staff-me (two builders relaunched after a 403 'subscription access disabled' API error killed the first two; the tree was clean). If the session ended: `git status`; uncommitted files belong to those two items: tsc, oxfmt, oxlint, commit by explicit path.
- NOT STARTED: C-shop, C-wallet-pass, C-shop-orders (money), C-wallet-tickets.
- NEXT: finish/commit C-staff-desk + C-staff-me (money review for C-staff-desk), then C-shop + C-wallet-pass, C-shop-orders + C-wallet-tickets (money review for C-shop-orders), reviews for the NOT YET REVIEWED list, `pnpm --filter @academorix/mobile inventory`, update this file, `lane check-request mobile-revamp`.
- Open note (coach dev review): an approved test-result suggestion is not listed again if the assessment sheet is closed without saving (review suggested also listing approved test suggestions).
- Open for owner/build lane: design folder missing (screens built without the boards), consent wording `mobile.safety.consents.photoOffBody`, server gaps, lockup artwork, P3 character field, mobile look in ui.md (details: section 9 of the git doc).

## CHECKPOINT (17 Nov, 96% of the 5-hour window; the build-box asked to hold until the 14:50 UTC reset)
- Done since the PARKED block: C-coach-match `fe9b42446` and C-coach-dev (committed right after; check `git log -3`). HALF-DONE: nothing. Working tree clean.
- (RESOLVED: C-coach-dev was finished and committed afterwards; see the top commit of `git log`.) Earlier note: C-coach-dev (coach development: assess sheet, tests, gradings detail, goals new/action/team, goal detail/form/sheets; files modified so far: app/development/gradings/[gradingId].tsx, app/goals/{action,new,team}.tsx, app/tests/{index,[teamId]}.tsx, components/coach/assess-sheet.tsx, components/goals/{goal-detail,goal-form,goal-sheets}.tsx and possibly more). Its builder agent may have finished after this was written: run `git status`, then `pnpm exec tsc --noEmit` (apps/mobile), oxfmt/oxlint on the files, commit by explicit path (strings are in the catalogue already if its add-strings ran; otherwise tsc shows missing keys: write them en, ar, ru).
- NOT STARTED: C-staff-today, C-staff-desk (money), C-staff-me, C-shop, C-wallet-pass, C-shop-orders (money), C-wallet-tickets.
- EXACT NEXT STEP: reviewer pass (special-category) for C-coach-match + C-coach-dev; then C-staff-today + C-staff-desk; C-staff-me + C-shop; C-wallet-pass + C-shop-orders; C-wallet-tickets; reviewer passes for the unreviewed groups; `pnpm --filter @academorix/mobile inventory`; `lane check-request mobile-revamp`.
- Wait for the message "resume" from the build-box session before starting anything.

## Commits since the Mac hand-over (`git log d985c686a..HEAD --oneline`)

- 373f11d54 chore(mobile): regenerate the route inventory and Maestro tours
- 22b64c575 feat(mobile): coach roster poster and team rows, notes feed with stripes, plans with the Studio lockup, Me with the official photo (C-coach-roster)
- e20e59301 feat(mobile): coach Today poster and stat counts, session rows, event card for coaches, register tiles and register sent view (C-coach-today)
- 4bc29ba71 feat(mobile): always-dark story viewer, clip player and walkthrough, story tray on the kit ring, drafts, share sheet, highlights queue (C-stories)
- 0e66f6d0d feat(mobile): athlete Home poster and team cards, Goals and Progress posters, Me with the athlete's face, My role (C-athlete)
- 7c1d09947 feat(i18n): mobile.ai.*, mobile.help.* strings for C-assistant (en, ar, ru), and any early keys of C-athlete
- 49631f120 feat(mobile): Assistant poster, states, answer panels, permissions, connect, usage, help and help chat (C-assistant)
- 768787437 feat(mobile): messages inbox, thread, new message, attachments, report panel (C-messages)
- f50018021 feat(mobile): community feed poster and stripe post cards, reactions counts, rules, compose, report, live list with the live pulse (C-community)
- 7ea0ebd0b feat(mobile): private sessions poster, rows, accept-and-pay price card, fixtures and results, fixture detail (C-sessions)
- fa1b3a030 fix(mobile): consent review (no unbacked team-photo blur sentence in the card photo withdraw alert, avatar options keep their disabled state)
- 8c1bb2422 feat(mobile): player card with flip back, trophy shelf, share picture and special award tiles (C-card)
- f150f9a48 feat(mobile): family Progress tab poster and ring, skills, gradings, challenge film and result, goals, Footbar (C-progress)
- cf4f6df94 feat(mobile): athlete character picker pieces, card photo consent panel, avatar builder restyle (B-characters)
- bddff2cee feat(mobile): notification inbox with stripe rows and swipe, bell, push banner, preferences matrix and quiet hours (B-notifications)
- 3a1ebabb1 fix(mobile): money review of payment methods (one date for the expired callout and the card pills, refusal callout shows no provider text)
- 7e0400ce4 feat(mobile): payment methods, add a card, wallet credit, enrolment offer, extra session (B-methods)
- 7129436fb fix(mobile): money review (receipt total from the server split, built before the attempt settles and shown before the pending checks; refund pill waits for the payout; poster opens the overdue invoice)
- e0a79abeb fix(mobile): safety review (read-only medical empty copy, no second sign toast, pickup verify resets on a new attempt and on mode change, test pinning the incident step routing)
- 9504268a4 feat(mobile): Payments tab poster, invoice, pay sheet with receipt, plan actions sheet, packs, refund progress (B-payments)
- 434573714 feat(i18n): mobile.* strings for B-switch, B-child, B-household, B-schedule, B-safety-a, B-safety-b (en, ar, ru)
- 08a57ea8d feat(mobile): incident report and list, concern, alerts, roll-call, cases, documents and sign form (B-safety-b)
- a9ff34bbb feat(mobile): safety home, pickup people and codes, coach release, guardian medical card, consents, access log, session safety, gate taps (B-safety-a)
- 5a00b48bb feat(mobile): schedule with month view, session rows, event poster, RSVP reason saved state, calendar links (B-schedule)
- 5a8e10d8d feat(mobile): Family tab poster, children and guardians, add a child, guest and trial invite answer, quote permission (B-household)
- fd41c2a77 feat(mobile): child profile poster, attendance ring, team page, calm checklist, contact preferences (B-child)
- 278e9f9cb feat(mobile): switch academy, profile and scope, settings with one security row, appearance presets, Academorix ID cards (B-switch)
- f9a18d298 fix(mobile): review of sign-in and security (no session token in test ids, calm AuthFrame, coarse device names, one deletion error, restore setting.ai.enabled in Arabic)
- 0422aec7c feat(i18n): mobile.* strings for B-home and B-invite (en, ar, ru)
- cb36156aa chore(mobile): regenerate the route inventory and Maestro tours
- 5f74fcfae feat(mobile): invite, join, consent, arrival journey, push reason, enrolment offers and declined notes (B-invite)
- fa0dc2eff feat(mobile): family Home poster, child cards with ring and count, announcements list, offer card (B-home)
- a178681f6 feat(i18n): mobile.security.*, mobile.accountDeletion.*, mobile.auth.*, mobile.findAcademy.* strings (en, ar, ru) for B-security and B-signin
- b2ce4a24f feat(mobile): welcome, language sheet, find academy, sign-in, phone and two-step codes, magic link, forgot password, verify email (B-signin)
- 71c8d4ee2 feat(mobile): security home, devices, passkeys, two-step, identity checks, delete account, suspended (B-security)
- ce3d27083 chore(ci): list the mobile progress ring and success tick in the illustration allowlist
- e55787636 fix(mobile): import the squircle constants from the domain package (previous commit imported names that do not exist)
- 4d43994b4 fix(mobile): face ring radius matches the squircle, staffTabs comment (review of A-identity and A-states)
- 9aa7f470f feat(mobile): tab order for coach and staff, dev-only kit gallery (A-tabsgallery)
- bcbf66fc8 feat(mobile): shared pressed, disabled and chip-row states (A-states)
- c59f8b930 feat(mobile): programme tone, HeroPoster, ToneGlow, faces and AvatarGroup, calm-routes test (A-identity)
- 0b0d38535 fix(mobile): kit text scales capped, external links open only https, mailto and tel
- 72aeacfc7 fix(mobile): kit review fixes (vitest alias, add-strings lock, scheduleOnRN, speed bars on a new value, story ring pressed state, code field announcements)
- 98ae80564 feat(mobile): CodeField and CodeDisplay kit pieces with a calm variant (A-motion)
- 5d15b03f4 feat(mobile): Rise, SuccessTick, ExternalMark and ExternalLink kit pieces (A-motion)
- a52185226 fix(mobile): type the Empty illustration branch; add mobile.kit.* strings (A-motion)

## Gaps and asks

See section 9 of the hand-over, and `.claude/worktrees/handover/mobile-revamp-milestone-A.md`. Summary: the design folder is not on the box (screens built without the boards: each item lists what needs the board); server and contract gaps were recorded, never faked; the consent wording `mobile.safety.consents.photoOffBody` (team photos blurred on photo withdrawal) is unbacked by code and needs an owner or legal read; lockup artwork, the P3 athlete character field and the mobile look in ui.md are asked of the build lane.
