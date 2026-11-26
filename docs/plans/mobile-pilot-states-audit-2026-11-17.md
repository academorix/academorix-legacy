# Mobile pilot flows: missing display states (audit of 17 Nov 2026)

Read-only audit of five flows against ui.md (loading, empty, error with a title, offline, 44 pt targets, Arabic mirrored, accessibility states). Display only: nothing here changes money logic, amounts, payment calls, permissions or what a button does. P1 = a failure or stale state that reads as a normal state, or a safeguarding or payment screen. All paths are under `apps/mobile`. Fix order: A schedule, B attendance and check-in, C messages, D safeguarding, E family payments; one check request per flow.

Findings that apply to every flow:
- `OfflineBanner` ("Changes are saved on this phone and sent when you're back online") is true only for the offline queue (RSVP, register marks, desk check-in, message text). Pickup, payments, new threads, bookings, safeguarding reports and incident or concern sending are never queued: they get a disabled button and the one-line `mobile.offline.needsConnection` (payments: `mobile.offline.payNeedsConnection`, alert answers: `mobile.offline.answerNeedsConnection`, stale money: `mobile.offline.staleAmounts`).
- A paused mutation (React Query pauses offline) leaves a button on its spinner. The fix is always `useIsOnline()` from `lib/connectivity`, `isDisabled={... || !online}`, and the line saying why.
- RTL is clean for physical classes; chevrons carry `mirror`. The only gap is member-written text not wrapped in `memberText()` (`lib/member-text.ts`; never on accessibility labels).
- The pressed-state baseline already lists `event-detail.tsx:321`, `month-grid.tsx:129` and `bubble.tsx:100`: skipped.

## A. Schedule and event (11)
- A1 `components/family/schedule-view.tsx:163`: QueryState without title -> `title.schedule`.
- A2 `app/events/[id].tsx:18`, `components/event/event-detail.tsx:125`: no title -> `title.session`.
- A3 P2 `components/event/session-booking-panel.tsx:104-107,163,244`: a bookings or waitlist failure makes the panel vanish; the quote row has no skeleton or error -> skeleton line while `quote.isPending`, a small Notice with Try again on `isError`.
- A4 P2 `session-booking-panel.tsx:201,299,336,352`, `components/event/coach-panel.tsx:180-185,255-261`: book, cancel, join or leave the waitlist, send reminder, cancel session not disabled offline (RSVP queues, fine) -> `!online` + note.
- A5 P2 `session-booking-panel.tsx:268,299,336,352,290`, `components/family/rsvp-actions.tsx:33`: `size="sm"` Buttons are 40 pt, the promo input about 42 pt -> `min-h-11`.
- A6 P2 `components/schedule/conflict-banner.tsx:26,38,39,47`: hard-coded English ("Schedule conflict", "Schedule warning", "Conflict", "Heads up", "and N more", "+N more") -> 4 keys with plural, en/ar/ru.
- A7 `components/event-card.tsx:59`: spoken label has no time, venue, cancelled or result -> build it like `SessionRow`'s `spoken`.
- A8 `components/schedule/month-grid.tsx:127,148`: today is marked by a border only -> add "today" to the spoken label.
- A9 `app/coach/(today)/schedule.tsx:143`: no offline cue for cached data -> `<OfflineBanner />` in the header.
- A10 P2 `event-detail.tsx:151,466`, `event/family-panel.tsx:59`, `event/coach-panel.tsx:374`: member text not isolated -> `memberText()`.
- A11 P2 `components/ui/section.tsx:46` (shared): the section action is about 36 pt -> `min-h-11 justify-center`.

## B. Attendance and check-in (14)
- B1 P2 `app/attendance/[eventId].tsx:364-367`: no `empty` on the register list (no marks, or a filter with no match) -> Empty compact, with a Show all action when filtered.
- B2 `attendance/[eventId].tsx:143-160`: a failed team query turns names into "Athlete" silently -> Notice "Couldn't load names" with retry.
- B3 `attendance/[eventId].tsx:478-488`: Save draft shows no busy state -> `ButtonSpinner`.
- B4 P1 `app/front-desk/index.tsx:125-158`: online roster check-in has no offline guard -> disable rows + note.
- B5 `front-desk/index.tsx:149`, `components/front-desk/desk-session-grid.tsx:41`: a session with zero arrivals has no empty line.
- B6 P1 `app/front-desk/gate.tsx:171,199`: Tap band and Scan QR not guarded offline.
- B7 `app/staff/(desk)/index.tsx:201`: no title -> `title.desk`.
- B8 P1 `app/staff/(desk)/pickup.tsx:112`: gates on `board.isPending`, so a failed load shows "No session to check in" -> `QueryPending` with title.
- B9 `app/staff/(desk)/walk-in.tsx:67-69`: lookup error is plain red text with no retry.
- B10 P1 `app/staff/(desk)/payment.tsx:203-209,258-264,319-323,477`: `payers`, `invoices`, `orders`, `products` never read `isError`: a failure reads as "No payers" / "No open invoices" -> an `isError` branch before each empty, with Try again.
- B11 `payment.tsx:558-560`, `app/staff/(desk)/register.tsx:224`: Create order and Submit not disabled offline.
- B12 `app/front-desk/visitors.tsx:371,198,349-359`: writes not guarded offline; near minors with no escorts the required choice shows no options and no explanation.
- B13 `app/front-desk/credentials.tsx:97,197`: no title (`title.credentials`); Report lost and revoke not guarded offline.
- B14 P2 `components/front-desk/desk-walk-in-match.tsx:96,111`, `payment.tsx:142,528`, `visitors.tsx:194`, `credentials.tsx:188`: `size="sm"` Buttons at 40 pt -> `min-h-11`.

## C. Messages (6)
- C1 P1 `app/messages/index.tsx:34,48,126`: while a search loads or fails `hits` is `[]`, so "No matches" shows -> skeleton while pending, "Couldn't search" with retry on error.
- C2 `app/messages/[id].tsx:396`: a thread with no messages shows only the header.
- C3 P2 `messages/[id].tsx:519-537,558-570`: attach, record and private-reply send are never queued but are not guarded offline (text send is correct).
- C4 P2 `app/messages/new.tsx:295-306`: new thread, group or broadcast Send not guarded offline; `preview.isError` (:59) is silent and sending stays allowed. Open question for the design lane: in direct mode the guardian-copy preview is not fetched although the header comment says it appears.
- C5 P2 `components/messages/bubble.tsx:203,217` (Discard, Try again at 40 pt), `bubble.tsx:123,191`, `components/messages/thread-row.tsx`: targets under 44; message text not isolated.
- C6 P1 `components/messages/report-panel.tsx:58-68`: the safeguarding report is not guarded offline.

## D. Safeguarding basics (12)
- D1 `app/safety/session/[eventId].tsx:67`, `verify/[eventId].tsx:62`, `incident/[id].tsx:34`, `roll-call/[id].tsx:36`, `incidents.tsx:50`, `alerts.tsx:18`, `index.tsx:38`: no title (keys `title.session|incident|incidents|rollCall|alerts|safety`).
- D2 P1 `app/safety/roll-call/[id].tsx:42`: the live roll call polls every 5 s; a failed poll or offline leaves the last figures with no stale cue -> "Updated HH:mm, trying again" from `isRefetchError` / `dataUpdatedAt`.
- D3 P1 `session/[eventId].tsx:274-330`: Arrived, Checked in, Start, End not guarded offline.
- D4 P2 `session/[eventId].tsx:186-231,256-266`: an empty staff list or roster draws an empty bordered box.
- D5 P1 `components/safety/emergency-alert-card.tsx:140-172`: I'm safe / Need help not disabled or explained offline -> `mobile.offline.answerNeedsConnection`.
- D6 P1 `verify/[eventId].tsx:171,300,337`: the coach's pickup verify, release and block not guarded offline.
- D7 P1 `app/safety/report-incident.tsx` (final Send), `concern.tsx:295-301`: the button reads "Sending..." for ever offline -> last-step `disabled={!online}` + note.
- D8 `incident/[id].tsx:189-229,274,230`: sign-off and advance not guarded offline; the error line has no alert role.
- D9 P2 `components/safety/known-athlete.tsx:46`: retry Button at 40 pt.
- D10 `components/safety/incident-photos.tsx:37-47`: a slow or failed photo leaves an empty square -> spinner, "Photo unavailable".
- D11 `components/safety/qr-scanner.tsx:87-89`: the "not a pickup code" hint changes silently -> `accessibilityLiveRegion="polite"`.
- D12 P2 `incident/[id].tsx:104`, `components/safety/roll-call-people.tsx:369`, `session/[eventId].tsx:227`: member text not isolated.

## E. Family invoices and payments screens (10; display only)
- E1 `app/family/(payments)/payments.tsx:52`, `app/invoices/[id].tsx:55`, `app/payment-methods/index.tsx:68`, `app/pay-split.tsx:128`: no title (`title.payments|invoice|paymentMethods|payment`).
- E2 P1 `payments.tsx:40,185-198`: `history` loading and error ignored: a failed load hides History; the History filter with nothing leaves a blank screen -> skeleton, "Couldn't load history" with retry, Empty compact.
- E3 P2 `payments.tsx:74`, `invoices/[id].tsx:64`: offline with cached data shows possibly stale money with no cue -> `mobile.offline.staleAmounts` (not OfflineBanner).
- E4 P1 `invoices/[id].tsx:177-206`, `components/commerce/pay-link-button.tsx:93-98`, `wallet-pay-button.tsx:134`, `pay-split.tsx:516-535`, `invoice-pdf-button.tsx:50`: Pay, Pay link, wallet credit and Share PDF not disabled or explained offline -> only `isDisabled` and `mobile.offline.payNeedsConnection`; no payment call changes.
- E5 `pay-split.tsx:127`: a missing target is a bare grey Text -> Empty with a way back.
- E6 `pay-split.tsx:110`: expired saved cards are filtered out silently -> one line "N expired card(s) are hidden".
- E7 P2 `app/payment-methods/index.tsx:224,202-250`: Make default at 40 pt; autopay, default and remove not guarded offline.
- E8 `components/family/payment-method-row.tsx:49`: `MethodTile` never gets `expired`, so an expired card looks normal on the Payments tab.
- E9 `pay-link-button.tsx:76-88`: nothing shows while the payment is being checked after the browser closes -> "Checking your payment..." live-region line.
- E10 `app/payment-methods/new.tsx:153-158`: Add card not guarded offline.
