# Mobile revamp: server and contract gaps, in launch order (17 Nov 2026)

Everything the mobile revamp found that the server or the shared packages do not provide. Each row says what the app does
meanwhile: nothing was faked in a screen. Rows marked "launch" change what a person sees on day one. The commit that found
each one is named so the finding can be read in full (`git show -s <commit>`).

## 1. Fix before launch (wrong or unsafe today)

| # | Gap | Where | What the app does meanwhile |
| --- | --- | --- | --- |
| 1 | The real Wallet pass prints the child's first AND last name (`memberName`); the design rule is first name only, and the pass shows no character, programme or valid-until | `services/platform/wallet/api.ts` ~163, `domain.ts` ~60 and ~168 | The in-app copy says what the pass really shows ("your child's name as it is in the academy's records, and the academy"); the preview face shows first name only. Fix the server and the copy together. |
| 2 | No family place-order endpoint: the only order write is `POST /commerce/admin/orders` (needs `orders.manage`); the quote is the same admin family | `services/money/commerce/api-admin.ts` ~329 to 430 | The shop gate hides the storefront ("not open yet"); the basket and check-out exist but a family device would be refused. A family endpoint must derive the payer from the caller, ignore free-form lines, unit prices, scope and kind, and check the athlete is the caller's child. |
| 3 | `useCreateInvoicePaymentLink` has no `gcTime: 0` (the one-time URL stays in the mutation cache for the default time) | `packages/academorix/api/src/react/commerce.tsx` ~445 (compare `useCreateMyInvoicePayLink` ~450) | The desk pay link panel resets on Hide and unmount; the URL is not guaranteed gone from memory. |
| 4 | Consent text says team photos are blurred when photo consent is withdrawn; no code does it | `mobile.safety.consents.photoOffBody` (en, ar, ru) | The card photo withdraw alert no longer repeats it; the older consent switch row still says it. Owner or legal to confirm or soften. |
| 5 | The invite flow records no terms or privacy acceptance | `AcceptRequest` has only `dateOfBirth` and the idempotency key | Frames 5 to 7 of the invite board are built on the analytics consent. |

## 2. Needed to switch on built screens (launch)

| # | Gap | Screens waiting | What the app does meanwhile |
| --- | --- | --- | --- |
| 6 | Family shop catalogue read: products, collections, pictures (signed URLs), sizes with sold-out, kit packs, "this child's team needs this kit" | shop home, collection, product, kit pack, kit prompt | Routes show "not open yet"; the components are built props-driven and mounted nowhere. |
| 7 | Collection points (venue, picture, who hands over, hours), a collection code and collected date on `OrderView`, a product picture per order line | checkout collection step, order collection block | Hidden; `OrderCollection` is mounted with null. |
| 8 | Wallet pass kinds beyond membership: trial and event tickets (admits, usedAt, cancelledAt, reason, door code), staff ID (gate code, role label, status, expiry), shop loyalty (stamps, points, rewardReady, redeem) | `components/wallet/ticket-*`, `components/staff/me-id-*`, `components/shop/loyalty-*` | Built props-driven, mounted nowhere. |
| 9 | Wallet pass: a reason for "not valid" (ended, stopped), a `validUntil`, a guardian flag (`can.addWalletPass`), a module flag, "already on this phone" (needs the owner's native PassKit decision) | wallet pass sheet | The face and states are built; the wiring shows only what the contract has. |
| 10 | Athlete `character` field, the 32-key asset map and the `Face` props (P3) | character picker and first-run step | Built props-driven behind `CHARACTER_PICKER_AVAILABLE = false`, mounted nowhere; faces keep the drawn avatar and initials. |
| 11 | Staff self-service reads: my payslips with a masked bank line, my credentials with expiry, my tasks and checklists, my shifts, and the member's own consent to show their photo on the public website; a `mine` filter or a submitter id on the expense view | staff Me | Pieces built, mounted nowhere; the claims block matches claims by name (only for holders of the read). |
| 12 | Guest invite kind, a family-side trial-invite read and answer, a quote-permission consent with a withdrawal, a `useMyFamilyInvites` hook | Family tab invites and quote permission | `InviteAnswer` and `QuotePermission` built, mounted nowhere. |
| 13 | Story stickers, direct story posts, saved clips, a highlight-reel to community-post hand-off, spaces and a space's photo album, pinned and poster-style posts, names in the blocked list, a live cover picture and score | stories, highlights, community compose | Not built or hidden; stories come from approved drafts only. |

## 3. Pictures and richer reads (improve screens)

| # | Gap | What the app does meanwhile |
| --- | --- | --- |
| 14 | Pictures on announcements, family offers, events (hero and host), venues and facilities (team page, session rows), product lines | Tone ground only; the components take an optional picture URL. |
| 15 | A sport or programme key on: notifications, message thread audiences, approvals, orders, safety child reads, the live match view and match report, footbar sessions, private coach views | Rows take the academy accent stripe instead of the programme tone. |
| 16 | A `userId` on session staff rows and private coach views (the official photo needs it) | The staff character shows instead of the photo. |
| 17 | Athlete enrolment carries the coaches (the child profile calls `useTeam` once per team) | One extra read per team. |
| 18 | A training streak for the athlete; a "permissions chosen yet" flag for the Assistant (first use); an arrival time on a register mark; an `approved` status and a VAT preview on refunds; a duplicate flag on expenses; `pictureUrl` on announcements; an unhide for hidden messages; the gate result's holder name and photo; the staff-invite preview | Not built or not distinguished; nothing faked. |
| 19 | Offline stores: a draft for incident reports and a queue for documents; the card extras awards with certificate files | Not built. |
| 20 | Video analysis on the phone (boards VideoPhone and VideoReadyNotice, 17 Nov): a notification kind for "Match video ready" (title, "N shirt numbers need you", deep link to the review) and for "The analysis didn't finish" (with a "Try again" action) and "A reel is ready to approve"; a retry write for a failed analysis; and a coach-wide read that carries the match title, the date and how many numbers wait (`useMyVideoJobs` returns only kind, status, start time and a link) | The coach's review row (components/video/review-entry.tsx, on the fixture and the match summary) shows ready, analysing, failed or approved for that fixture, with the board's wording; no push notice, no Try again, no coach-wide list. The failed row says "Not counted against your footage hours" as the board does; the server counts videos, not hours: design lane to confirm the unit. |

## 4. Smaller contract notes

- `FinanceSetup.branches` is not narrowed to the caller's own scopes (a refusal shows inline).
- `PbSuggestionView` has no `appliedAt`; the app uses equality with `from` and the card value.
- `useAttributeSuggestions` has no `enabled` option (the app gates it by mounting).
- `VideoIdentities.roster` sends non-consented children's names to the client, which filters them out (the console uses it too): consider trimming server side. The video board's frame 1 shows a dimmed row with that child's name ("No video analysis consent, can't be picked"); the app shows only a count of those left out, never who, until the design lane confirms the name may show.
- `pickup.code.<code>` and `pickup.cancel.<code>` test ids end in the code value (documented in spec 050); a pickup code has no id of its own.
- Page-based reads: the notes feed returns `nextCursor` but the hook gives only the first page.

## 5. App-side gap that needs a decision: the phone's connection state is never wired

`lib/connectivity.ts` reads React Query's `onlineManager`, and nothing in the app feeds it the phone's real network state (no `expo-network` or NetInfo in `apps/mobile/package.json`; the file header says "left for future work"). On a phone `onlineManager` stays "online", so on a real device today: every offline guard added to the pilot flows (disabled Pay, check-in, Send, emergency answers and their "needs a connection" lines), the offline states and the offline banner never show, and a failed request is told apart from "no connection" only by its error text. Wiring it needs a native module (`expo-network` is the Expo-supported one): a NEW DEPENDENCY, so it is a lead or owner decision, not tonight's work. Two things to decide with it: (1) the wiring itself (`onlineManager.setEventListener` over the network state, with "reachable" not just "connected"); (2) the emergency alert answers (`components/safety/emergency-alert-card.tsx`) are now NEVER disabled for a missing connection (check advice, `409aba573`): a wrong "offline" report must not block a parent's reply in an emergency, and a paused send goes out on reconnect ONLY while the app stays open: nothing queues an emergency answer (`acknowledgeEmergency` is a plain mutation, not in the offline outbox), so a person who closes the app offline loses it. Open item for the lead: queue it like the other offline writes, or show a clear failure. Until it is wired the guards are inert (nothing is wrongly disabled).
