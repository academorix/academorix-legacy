# Inspection spine, wave 6: the handshake with the academy (web)

Source: `INSPECTION-END-TO-END.md` sections 4 and 8, `PRESENCE-AND-PROOF.md`, spec `apps/academorix/help/src/internal/specs/oversight-api.md` section 12.5.
Branch `feat/oversight-beta-demo`. Wave 6 is the web side of wave 1's handshake: the inspector's changing code at the start and at
the close, the academy's side (demo only), the public page for an academy that is not on Academorix, and the handshake as facts
on the visit page and in the report. The contract was NOT changed (its needs are in section 4). Nothing was run: the tests are
written for the final pass and the checks done are static (oxfmt, the app's typecheck, the app's lint and its check scripts, the
i18n check, oxlint on the new files).

## 1. What was built

| Item | Where |
| --- | --- |
| The rules, pure (offer, the six digits from the seed, the stage, the public address and token, who stands for the academy, the receipt at the close, the facts, what a refusal means) | `lib/handshake.ts` |
| The inspector's side: a card on the visit (before the start, and inside the sign-off for the close) and the screen it opens: the inspector's own approved photo as the academy will see it, the six digits worked out on the phone from a seed held in memory, a countdown to the next code, "The academy is confirming", the result (confirmed, refused, skipped, each neutral), "The academy can't confirm" (skip with its reason), the address for an academy off Academorix (shown on request, copyable). A sheet on the visit page, in place inside the sign-off | `components/handshake/inspector-handshake.tsx`, `use-handshake.ts` |
| The seed: made by `beginHandshake` (a withheld call), kept only in the hook's state; never the outbox, never storage, never the query cache; gone when the screen closes. The digits are `handshakeCodeOf(seed, now)` on every tick, so they keep changing with no signal | `use-handshake.ts`, `lib/handshake.ts` (`codeFaceOf`) |
| The academy's answer: the visit is asked again every 3 s while the code is shown (`getVisitChecklist`, the visit's `handshake.<phase>`); an answer that was on the visit when the code was made (an earlier refusal) is the baseline and is not this code's answer | `use-handshake.ts`, `lib/handshake.ts` (`stageOf`, `shouldPoll`) |
| Never for a mystery visit; only for the visit's own inspector; the start before the visit begins, the close while it is open | `lib/handshake.ts` (`offerOf`) |
| The sign-off's academy part: Received (never "agreed"), Declined, Refused to sign (recorded, never stops the close); signed on the academy's own screen, or on THIS PHONE (the weakest form, flagged, needs who held it: a role and an adult's name that refuses a person). It travels with the close through the outbox (`receipt`, `representative`, `handPhone`) | `components/handshake/receipt-section.tsx`, `representative-fields.tsx`, `components/field-kit.tsx` (`CloseForm`), `lib/outbox*.ts`, `lib/inspector-outbox.tsx`, `lib/visit-overlay.ts` |
| The academy's side, demo only (`/academy-side/handshake`, a new tab "Confirm a visit"): the code (one answer for a code that does not work, the lock counted down and the button held), who is at the door (name and approved photo, authority, kind, phase; a person with no approved photo is said plainly), Confirm with who stands for the academy, "I am not confirming" with neutral reasons, the stale code; below it the summary and "Received" of a visit under way (the inspector, both handshake times, the findings by severity with reply dates, Received / Decline with who stood for the academy, the answer with its assurance) | `screens/academy-side-handshake.tsx`, `screens/academy-side-receipt.tsx`, `components/handshake/visitor-card.tsx`, `components/academy-side-kit.tsx`, `app.tsx` |
| The public page (`/confirm-visit#<token>`, a real public route, no sign-in): the token is read from the fragment (never sent to a server or a referrer), a code is asked for (the same answer for every link), then entered with who stands for the academy; the one `code_invalid` message that names the ways a code fails and offers a new one; the lock after five tries; the result shows only the inspector's name and photo, the authority and the kind; how to check the visit is real (the authority's number, in its hours). Never listed by a search engine (`robotsFor` is `noindex` for every page but the register's; a worker test was added) | `screens/public-handshake.tsx`, `components/handshake/public-frame.tsx`, `app.tsx`, `worker/headers.test.ts` |
| The handshake as facts of the visit: start and close, each "confirmed by the academy", "the academy did not confirm", "skipped, not confirmed by the academy" or "not done", in the same quiet tone (never a judgement of the academy); on the closed report also what the academy did at the close and, when it signed on the phone, the flag | `components/handshake/handshake-facts.tsx`, `ClosedReport` in `components/field-kit.tsx`, the in-progress visit on the phone and on the tablet |
| Words in en and ar (the other 13 languages are deferred by the owner): 187 keys under `oversight.handshake.*` (in production too) and `oversight.academySide.handshake.*`, `oversight.academySide.receipt.*`, `oversight.academySide.nav.handshake` (demo only, so a production build drops them) | both `oversight.json` catalogues |
| Accessibility scan routes: the public page with a token and without, the academy's side page | `tests/a11y/routes.json` |
| Pure tests (written, not run) | `lib/handshake.test.ts`, `lib/handshake-close.test.ts`, `worker/headers.test.ts` (one case) |

## 2. How the pieces fit

- **A confirmation, never a key.** A refusal or a skip never blocks the visit or the close. Every state is a fact with a neutral
  tone: confirmed has the success mark, everything else the quiet one. The academy's refusal reasons are shown in neutral words
  (`cannot_verify` and `not_expected` being recorded as provisional is a later contract decision; nothing on screen says it).
- **Where the academy's person signs.** On its own screen (the stronger proof, `signReceived` on the academy side) or on the
  inspector's phone. The contract decides the assurance: `closeVisit` records `hand_phone` for `handPhone: true` AND whenever the
  academy has not signed Received on its own screen. The inspector's form therefore asks where the academy signs and says which is
  the weakest; the report then shows the flag from `report.assurance`.
- **The seed.** A secret. It is made by `beginHandshake` and read from the withheld call's own state (`mutate`'s answer); it is not
  in the outbox (an offline handshake is not queued: the seed has to be made once with a connection), not in `localStorage`, not
  in the cache. The public token that comes with it is held the same way and is only drawn when the inspector asks for the address.
- **The address for an academy off Academorix** is `<this host>/confirm-visit#<token>`: the host the inspector is on, because the
  contract carries the token and not an address. A production build may name the register host instead (open item 7).
- **Privacy.** The academy sees the inspector's name and approved photo (an official's, the academy's screen only), the authority and
  the kind of visit, never a position, a flag or a mystery visit. The name of who stands for the academy is an adult's and refuses a
  person (`holdsAPerson`: a reference to a child, an email address, an identifying number). Nothing of a child is on any screen.
- **Assumed owner answers used** (`INSPECTION_ASSUMPTIONS`, never stated as final on a screen): 9 (hand-the-phone signing is the
  weakest form, flagged: `handPhone: "weakest_flagged"`).

## 3. Checks done (static only)

oxfmt on every touched file; `pnpm --filter @academorix/oversight-console typecheck` (no error in a new or changed file beyond the missing
`@heroui-pro/react` knock-ons that were already there; the six `inspector-outbox` errors are wave 5's keys not yet in the
catalogue); the app's lint scripts (`check-no-fixtures`, `check-pressables`, `check-pickers`, `check-console-rules`, `check-cursors`,
`check-ai-mark`, `check-rtl`, `check-query-keys`, `check-illustrations`: ok; `check-strings`: clean for wave 6, the only findings are
wave 5's five keys); `pnpm --filter @academorix/i18n check`: ok; oxlint clean on the new files. `gen:spec` was NOT run: the contract
was not changed.

## 4. What is not built, and contract gaps (not papered over)

1. **No time of a handshake on the officials' reads.** `VisitChecklist.handshake`, `VisitTimeline.handshake` and the close preview carry
   the STATE only. The times are on the academy's receipt (`VisitReceipt.startedAt`, `endedAt`), which an official cannot read. So
   the visit page and the report show the facts without a time. Needed: `startAt`, `endAt` (and, for a skip, the reason; for a
   confirmation, the representative's role) on `VisitChecklist.handshake` and `VisitTimeline.handshake`.
2. **No read of one handshake's state.** The inspector's screen learns the academy's answer by asking the visit again, so a SECOND
   refusal of a new code shows no change (the visit already says refused), and a refusal shows no reason. Needed: `getHandshake({
   handshakeId })` (state, decided time, reason) or `handshakeId` on the visit's summary.
3. **The seed needs a connection once.** `VisitPack` carries pre-issued challenges but no handshake seed, so the code cannot be made
   with no signal at all, and `skipHandshake` is a live call too. Needed: a seed per phase in the pack (or the seed derived from a
   per-visit secret the pack carries), and a skip that can wait in the outbox.
4. **The public page cannot tell a code that ran out from a used one, another visit's, or one never sent** (the contract answers one
   `code_invalid` on purpose). The page says so in words and offers a new code. After the fifth wrong try the lock lasts until a
   new code is asked for; in the fixture `requestPublicHandshakeCode` does not reset the attempts, so a locked page stays locked
   in the demo. Needed: the fixture (and the server) reset the count when a new code is sent.
5. **The demo's one-time code is not shown anywhere.** Nothing is sent in the demo and the code is derived inside the fixture
   (`publicCodeOf(handshakeId)`); a screen may not import the fixture and the contract has no demo read of it. A tester of the
   public page cannot finish the flow by hand. Needed: a demo-only way to read it (like `api.demo`'s sample sign-in), or the
   fixture answering it in `requestPublicHandshakeCode` for the demo build only.
6. **A skip cannot be withdrawn.** `skipHandshake` after a confirmation is `already_confirmed` (said in words); once a handshake is
   skipped, showing the code again is the only way back, and the visit's summary then says confirmed.
7. **The address of the public page is the host the inspector is on.** `HandshakeSeed` has a token, no address. A production
   setting should name the register host (or a short link) so the academy opens it on a host it knows.
8. **No QR code.** The brief says the academy "scans or reads" the code; a QR needs an image library and no dependency was added.
   The address is shown as text with a copy button, and the digits are read aloud as groups of three.
9. **The academy's own console is not here.** The academy's pages are demo-only samples in this app (`/academy-side/handshake`); in
   the real product they live in the academy's console, which calls the same contract (`lookupHandshake`, `confirmHandshake`,
   `refuseHandshake`, `getVisitReceipt`, `signReceived`).
10. **The summary lists only visits whose `phase` is `arrived`.** `getVisitReceipt` is `not_found` before a visit begins; a visit that
    is done may no longer be in `getAcademyVisits`, so its receipt may not be reachable from the sample page (the contract has no
    list of receipts).
11. **A real authenticator** is not involved: the academy's Received is signed with `web_passkey` by the fixture; the sign-off on the
    phone has no signature of the academy's person at all (the weakest form, as the contract says).

## 5. What the final pass should look at

- Run `lib/handshake.test.ts`, `lib/handshake-close.test.ts`, the older outbox suites the close payload touches (`outbox-draft`,
  `outbox-send`, `outbox-typed`, `visit-overlay`, `outbox-engine`), `worker/headers.test.ts`, and the contract suites
  `contract.inspection-presence.test.ts`, `contract.academy-side.test.ts`, `http.parity.test.ts`.
- In the browser as sample inspector two (`/inspector/visits/ins_today_4` or the tablet's checklist): "Show my code" before the start:
  six digits that change every 30 s on the clock (compare with the fixture's `handshakeCodeOf`), the countdown and its bar, your own
  photo with the verified mark, "The academy is confirming". Network off after the code is shown: the digits keep changing and
  the offline line appears; network on: the answer arrives. Close the sheet and open it again: a NEW code (the old seed ended).
- In a second window on `/academy-side/handshake` (the sample owner of the same academy): read the digits, see the inspector, Confirm
  (role and name; try a name with an email address, a 10-digit number and "ATH-2291": refused at the field), see the inspector's
  screen turn to "The academy confirmed the start". Then "I am not confirming" with each reason: the inspector's screen says "The academy
  did not confirm", the visit goes on, the exceptions inbox gets an entry-refused row. Ten wrong codes: the lock with its countdown,
  the button held, a correct code refused until it ends. A code typed a minute late: the stale message and a new lookup.
- "The academy can't confirm" on the inspector's screen with each reason: "Skipped", the visit page says so; after a confirmation the
  skip is refused in words.
- The sign-off (phone and tablet): the close handshake inline (Escape puts it away), Received on the academy's own screen, Declined, Refused
  to sign, Received on this phone (role and name required, the flag shown); close; the report shows what the academy did and, for the
  phone, "Signed on the inspector's phone: the weakest form, marked for review". On the academy's page the summary of the visit under
  way: findings by severity with reply dates, Received (with who stood for the academy), Decline (confirmed first), "already answered".
- The public page: `/confirm-visit` with no token (the incomplete-link notice), `/confirm-visit#<token>` copied from the inspector's
  address: ask for a code (the same words for a made-up token), the resend countdown, five wrong codes (the lock), a new code lifts it
  (it does not in the demo: gap 4), the result with the inspector's name and photo only. In Arabic and in dark; on a narrow phone;
  focus and Escape; the title never holds the token; the response carries `X-Robots-Tag: noindex, nofollow`.
- A mystery visit never shows a card, a sheet or a fact of the handshake.
- That no storage key, log or outbox row holds a seed, a public token, a code, or a representative's name (the close item keeps the
  representative until it is sent, like the sign-off's own note).
- RTL and a narrow phone for the sheet, the inline panel, the academy page and the public page; no text under 12 px; the digits and
  the address are left to right and never mirrored.
