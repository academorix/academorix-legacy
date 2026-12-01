# Threat model: events and parties packages (ACA-1498, LV12)

Risk: HIGH (money: a price, a deposit, a guest pay link; an outside hirer's contact details; children at parties).
Scope: the server parts only, `services/academy/facilities` (`hire-packages.ts`, the package path of `hire-quotes.ts`,
`series.ts` deposit release, the cancel guard in `endpoints.ts`), `services/money/commerce` (`releaseBookingDeposit`
for a guest invoice), the domain rules (`packages/academorix/domain/src/core/facilities/hire-packages.ts`) and the client
contract and generated hooks (`@academorix/api` `hire.ts`). The screens (apps/venue, the public offer in apps/sites) wait
for their board and ACA-2653.

## What is built

A package is a packaged event or party: spaces of one branch, a set length, a VAT-included price in integer minor units,
the extras included, the most guests, an optional own deposit. It is sold through the one quote flow (ACA-1279): a hire
quote made from the package, sent, approved by a second manager when anyone under 18 takes part, then paid through a
guest pay link (the space is held by a pending booking; commerce issues one guest invoice per quote and mints the link).
Commerce's signed provider path marks the invoice paid; `guest-invoice-paid` confirms the booking, holds the deposit and
accepts the quote. After the event the deposit is released (the way it was paid) or kept.

Off by default: `facilities.eventPackages` (off in development, staging and production, in no all-on list) on top of
`facilities.hireIncome`, and the `payments` money module (ACA-2235). Off = `not_found` / `money_module_off` before any
read, write or replay.

## Assets

- The package price, the add-on prices, the deposit and the totals of a quote (what the hirer is charged).
- The one guest invoice per quote and its pay links (the token is a bearer credential).
- The held booking (the space and the window) and the deposit's state.
- The hirer's name, email and phone (on the quote and the held booking).
- The academy's approval for a quote anyone under 18 takes part in.

## Actors

Managers (`facilities.manage` at a scope), other staff (front desk, coaches), families, another academy's staff, an
operator in a support session, an outside hirer holding a pay link, commerce (internal caller and event publisher).

## Threats and controls

| # | Threat | Control | Test |
| --- | --- | --- | --- |
| T1 | **Price tampering**: a request sets a lower price, extra amount, deposit or share to confirm | A package quote's lines come only from the stored package and the catalogue (`packageQuoteLines`); the request has no amount field for a hire (`lines` refused, `payToConfirmBps` other than 10000 refused); the end follows from the package's length (a different `end` refused); the deposit is the package's or the space's by rule (`packageDeposit`). The pay link's lines are built from the stored quote (`payLinkInvoiceLines`, must add up to `dueNowMinor` or it throws), and commerce refuses an invoice whose total differs from `expectedTotalMinor` (nothing created) | domain `hire-packages.test.ts`; Encore "priced from the stored package only" |
| T2 | **Stale price**: a package price changes after the quote | A quote is a document: it records the package version it was priced on and keeps its own frozen totals; the change applies to the next quote | Encore `packageVersion` check |
| T3 | **Cross-tenant access** to a package, a quote, a sale, an approval, a pay link or a withdrawal | Tenant from the session only (`tenantCaller`, `withTenant`); RLS ENABLE + FORCE on `hire_packages` and `hire_package_sales` (migration 16); any id outside the caller's academy or scope answers the same `not_found`; the payment message is processed inside its own tenant (a message naming another tenant finds nothing) | Encore cross-tenant and RLS cases; `migrations.test.ts`; `erasure.test.ts` |
| T4 | **Cross-branch access** inside one academy | `facilities.manage` at the package's scope (its spaces' branch) and at the quote's scope; another branch's manager sees and changes nothing | Encore "other branch" cases |
| T5 | **Self-approval**: the person who made a quote with children taking part approves it | `approvalProblem`: never the maker, never in a support session, once, only a sent quote with no link; the database repeats it (`hire_package_sales_second_person_check`) | domain + Encore approval cases; DB CHECK case |
| T6 | **Support-session abuse** | Approval refused inside a support session; audit names the operator and the session (`supportReason`) | Encore support-session case |
| T7 | **Deposit / payment replay**: a second link or a redelivered event charges or confirms twice | One invoice per quote (`hire-quote:<quoteId>`, commerce idempotent by externalRef); a second link mints a fresh token for the SAME invoice and the SAME held booking; `onPackagePaid` moves `awaiting_payment` → `paid` once (versioned UPDATE under the facilities lock); a redelivery finds `paid` and changes nothing; the deposit release is keyed per booking in commerce (`booking-deposit:<id>`) | Encore replay cases |
| T8 | **Payment mismatch or forgery**: an event with another amount, currency, invoice, state or ref | `onPackagePaid` confirms only an exact match (`paidMatches`, the sale's own `invoiceId`, state `awaiting_payment`, a `hire-quote:fhq_…` ref); anything else changes nothing and is logged with ids only. The event comes only from commerce's signed provider path (no endpoint marks anything paid) | Encore mismatch cases |
| T9 | **Selling a space twice / a link for a space no longer held** | The hold is a pending booking made under the facilities lock with the booking clash check (`preview`); a clash refuses the link; the held booking can't be cancelled by hand or by a blackout / maintenance block that cancels clashing bookings (`facilities_booking_held_by_pay_link`); a payment that comes when the hold is no longer pending confirms nothing and accepts nothing (fail closed, ids logged); a quote with a link out can't be declined, replaced or expired by a read, and every quote move (decline, hand expiry, replace) takes the same facilities lock as the hold, so a move and a new hold never both pass the open-link check | Encore clash, cancel, block, stale-hold payment, lock and decline-race cases |
| T10 | **Paying a withdrawn, closed or lapsed offer** | Withdrawal voids the invoice first (commerce refuses a paid one under the invoice lock, so a payment in flight wins), then the sale is `withdrawn` for good and the hold let go; a withdrawn quote takes no new link (replace it: a new number, a new invoice). The link never outlives the quote: commerce caps its life at the quote's `validUntil` (`linkExpiresBy`; a bound already passed is refused before anything is created). The link step reads the quote again under the facilities lock before it records the invoice; a quote closed or lapsed meanwhile gets no link (the new invoice is voided, the hold let go). A matching payment that settles after the validity (by the provider's `paidAt`) or for a quote no longer sent or viewed is recorded but accepts nothing: the quote settles expired, the hold is let go, the refund goes through Payments (ported from the w6 fix 14ee676c96) | Encore withdraw, link-cap, paid-after-validity and closed-quote payment cases; commerce `guest-invoice.test.ts` link cap |
| T11 | **Token leakage** | The token is answered once by `sendPackagePayLink` (a `sensitive` endpoint); it never enters the idempotency store (the stored answer of the hold step holds ids only), a log, an audit value or a row; commerce stores only its hash | Encore "token is never stored or audited" |
| T12 | **Children's safety**: a party with children paid and held before the academy has looked | Anyone under 18 taking part: no deposit (the hire's rule) and a second manager's approval before any pay link | Encore approval cases |
| T13 | **Deposit returned to the wrong place** | The release names the quote's guest invoice (read from the sale row, never a request) and refunds its deposit line the way it was paid; a wallet refund is refused for a guest invoice; commerce validates the ref (`hire-quote:` only) | Encore release case |
| T14 | **PII in audit, logs or the public offer** | Audit holds ids, words and minor units (never a hirer's detail, a package name or a token); warnings log ids only; the public offer (`siteHirePackages`) returns names, prices and space and extra names only | Encore audit and public offer cases |
| T15 | **Feature reachable while off** | Hire flag → packages flag → money gate run first on every endpoint and on a package quote; the public offer is `not_found` while any is off | Encore flags-off and money-off cases |

## Residual risks and decisions

- A pay link lives as long as commerce's `commerce.guestPayLinkDays`, never past the quote's validity; while it is out,
  the quote is not expired by a read (the academy committed to the offer when it sent the link). Withdraw the link to
  end it earlier, and to let the space go once the validity has passed.
- A payment started on a link just before the validity ended and settled just after it (3-D Secure) is recorded but
  does not accept the quote or keep the space: staff refund it through Payments (the documented choice of the w6 fix).
- A package price edit is one manager's change (as any hire price edit today); the second-person rule covers the
  approval of a quote with children, not the catalogue. Requiring a second person for catalogue prices would change
  the existing price flow and is left to the owner.
- The deposit line is a VAT-included line of the guest invoice, as for a member hire's order today (commerce applies one
  rate per invoice); the total charged equals the quote's `dueNowMinor` exactly.
