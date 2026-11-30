# Threat model: use and money by space, off-peak price suggestions (ACA-1495, LV8)

Risk: HIGH (money). Written before the code (ideas-build wave b3, 29 Nov 2026). Server parts only:
`services/academy/facilities` (`space-money.ts`, pure rules in `space-money-core.ts`, migration 15) and the existing
`services/platform/ai` `generate` (capability `facilities.price-suggestion`). Screens (`apps/venue`, boards VenueUse and
HirePricesSheet) wait for ACA-2653; nothing is added to the console bundle.

## What it does

- **Use and income per space over time** (`GET /facilities/space-money/use`): open, used, peak and off-peak minutes,
  utilisation in basis points, and hire income (the frozen price of each confirmed hire, before tax) per space per day,
  week or month, over at most 366 days.
- **Off-peak price suggestions** (`POST /facilities/space-money/suggestions/run`): the server's rule reads the last
  eight full weeks of a space's off-peak use and suggests a lower off-peak price when it is mostly unused, a higher one
  when it is nearly always used. The Assistant only writes one plain sentence per suggestion.
- **A person applies a price, another person approves it**: a manager proposes a price from an open suggestion
  (`propose`); a SECOND manager approves exactly that price (`approve`), and only then does the space's off-peak price
  change, in the same transaction. The proposer may withdraw; a second manager may reject; an open suggestion may be
  dismissed. A suggestion never applies itself.

## Gates (every endpoint, in this order, before any read, write or replay)

1. The session's academy (`tenantCaller`). Tenant and scope are never request fields.
2. The flag `facilities.spaceMoney` (capability, off in development, staging and production; an operator may switch it
   on per academy): off = `not_found` (`facilities_space_money_not_available`), nothing read or stored.
3. The money gate (ACA-2235): the `payments` module, read from the flag store only (fails closed): off =
   `money_module_off`. `space-money.ts` is listed under the `payments` row of `MODULE_SERVER_GATES`.
4. `facilities.manage` somewhere (`requireSpaceManager`), then the exact check at each space's own scope path. A space
   or a suggestion the caller does not manage answers `not_found`, the same as another academy's id.

## Assets

- The off-peak price of a space (`facility_profiles.pricing.hourlyMinor`): what every new hire and member booking is
  charged.
- Hire income figures (counts and minor units of an academy's hires).
- The suggestion rows (`space_price_suggestions`): prices, the proposer's and decider's user ids, counts.

## Threats and controls

| # | Threat | Control | Test |
|---|---|---|---|
| T1 | **Price tampering**: a client sends a price it should not (a typo, a huge or negative number, a float, a value swapped between what the approver saw and what is sent). | The server computes every suggested price from its own data (integer minor units, `floorDiv` / `ceilDiv`, no float). A proposed price must be a safe integer ≥ 1, different from the price the suggestion was made on, within half to one and a half times it, and never above the peak price (`proposalProblem`). The approval must name exactly the proposed price (`facilities_price_change_mismatch`). The new price goes through `validatePricing`. Database CHECKs bound every price column. The client never sends the current price. | core: "a proposed price"; Encore: "propose: whole minor units inside the bounds", "the approval must name the proposed price"; gates: "no request carries … a current price" |
| T2 | **Self-approval** of a price change. | `deciderProblem`: the approver and the rejecter are never the proposer (actor = the person acting; in a support session, the operator). The database repeats it: `space_price_suggestions_second_person_check` (applied / rejected need `decided_by <> proposed_by`; a withdrawal is the proposer's own). | core: "the second-person rule"; Encore: "the proposer can't approve or reject", "the database refuses a self-approved price change" |
| T3 | **Support-session abuse**: an operator acting for a manager proposes or approves a price; or **no person at all**: two academy API keys holding managers' rights propose and approve with nobody present, or a system job's sign-in moves a suggestion. | Propose, approve and reject refuse any request inside a support session (`facilities_price_change_in_support_session`), before the replay. Propose, approve, reject, withdraw and dismiss refuse an academy API key or a system job's read-only sign-in (`callerProblem`, `facilities_price_change_needs_a_person`), before the replay, and the wire offers such a caller no move (ported from the w6 build's `requirePerson`, re-cut i8). | Encore: support session cases, "a price change needs a person"; core: "only a person signed in proposes or decides"; gates: source order |
| T4 | **Cross-tenant access** (read or move another academy's suggestion, see its income). | Tenant from the session only; RLS ENABLE + FORCE with the tenant policy on the new table (migration 15); every read and write inside `withTenant`; an unknown or foreign id is `not_found`. | Encore: "tenant isolation" (list, all five moves, RLS read as the other tenant); migrations.test (RLS state); erasure.test (the rows go with the academy, only with it) |
| T5 | **Cross-branch access** inside one academy. | `facilities.manage` at each space's own scope; rows filtered per scope; a manager elsewhere sees no row and gets `not_found` on a move. | Encore: "only facilities.manage", "a manager of another branch: not found" |
| T6 | **Stale apply**: approving a suggestion made on a price that has since changed (a manager edited it, another approval ran). | The suggestion keeps the profile version and price it was made on; the approval re-reads both under the academy's facilities advisory lock and updates the profile `WHERE version = <that version>`; anything else is `facilities_price_changed_since_suggestion` and nothing changes. Suggestions expire after 14 days. | Encore: "a price changed since the suggestion …", "an expired one takes no proposal" |
| T7 | **Replay / double apply** of an approval. | `Idempotency-Key` per tenant and actor (24 h): the same request answers the same result and changes nothing twice; the moves update `WHERE id, version, status`, so a second, different request finds the suggestion no longer `proposed`. | Encore: "a replay of the same request answers the same and changes nothing twice" |
| T8 | **Race**: two runs, or a run and a proposal at once. | At most one live (open or proposed) suggestion per space (partial unique index); a run writes under the academy lock; a clash is `aborted` ("reload"). A space with a proposal waiting gets no new suggestion. | core: "makes none while a proposed change waits" |
| T9 | **The Assistant states a wrong number or leaks data.** | The model sees words only (space kind, direction, a use band word — very low / low / very high, never a fraction or share — weekday names): no number, price, currency, space name, person or title, and it is told to say only lower or higher, never by how much. It answers through a tool; each note is checked (`cleanNote`, after folding compatibility forms, marks, joiners and tatweel: no digit or other number character of any script; no number word, ordinal, fraction or multiple — half, halve, quarter, fifth, double, twice, forty, thousand … — in English or Arabic; no currency sign, code or name — dirham, riyal, dinar, pound, dollar, euro … and the Arabic names; no percentage as a sign or a word — %, ٪, percent, per cent, percentage, بالمئة, نسبة; no link or markup; ≤ 240 characters), else the fixed sentence. The numbers on screen are always the server's. The AI service redacts, meters and refuses as it always does; AI off or refusing = fixed sentences. | core: "the Assistant's sentence" (number words, fractions, percent and currency words in English and Arabic; the prompt passes its own filter); Encore: "a note with a number is dropped", "so is a note that states a number in words" |
| T10 | **The suggestion applies itself.** | No code path writes a price from a run; only `approvePriceChange` writes, and only a proposed price approved by a second person. | Encore: "a run … never changes a price" |
| T11 | **Income figures overstated.** | Only confirmed hires count as income; awaiting-payment hires are reported apart; a hire priced in another currency is counted, never added; a booking's frozen quote is the amount (never today's price). | core: "use and income by space" |
| T12 | **Personal data in money records or the audit.** | `basis` holds counts only; the audit records ids, prices and counts (`price_suggestion.made`, `price_change.proposed` / `.applied` / `.rejected` / `.withdrawn`, `price_suggestion.dismissed`), never a hirer, a name or a title. | Encore: audit assertions |

## Accepted and open

- **Direct price edits** (`updateFacility`, `facilities.manage` at the space) stay a single manager's power, as before
  this change, audited as `facility.updated`. The two-person rule covers price changes made from a suggestion. Whether
  every off-peak price change must also need a second person is a product decision for the owner / CTO (recorded in
  the build report), not something this change may impose on the existing flow.
- Suggestions go only to a space whose price is set on the space itself; a space that inherits its price is listed as
  `inherited_price` (applying to a parent would change every child's price).
- The flag stays off everywhere and out of every all-on list until the owner launches it.
