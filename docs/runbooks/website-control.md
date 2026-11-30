# Website control from Ops — owner runbook

What this covers: the Ops > Website section (promotions, status chips, providers, the price catalogue, pages,
structure, redirects, activity, fallbacks). The service is `services/platform/website` (its `README.md` and
`AGENTS.md` have the rules). Values of secrets are never written here: names only.

## 1. Who can do what (the roster capability)

Reading any Website screen needs only to be an operator (roster, second factor on this sign-in). **Changing**
anything needs the roster capability `website`, and most changes ask for a fresh second factor again.

1. Ops console -> **Roster** -> pick the person (or **Add**) -> tick **website** -> give a reason -> Save.
2. The two people who approve each other's prices and promotions both need `website` (the approver must be a
   different operator than the one who submitted).
3. Remove the capability the same way. A page publish someone scheduled is refused if they no longer hold it
   when its time comes (the schedule is dropped and the history says so).

## 2. The Sanity token (`SanityOpsToken`)

Needed only for Pages, Structure and Redirects (they read and publish the site's words in Sanity). Without it
those screens say "the content engine is not set up"; the public site and the other screens are unaffected.

1. <https://www.sanity.io/manage> -> project **8h1qe8ww** -> **API** -> **Tokens** -> **Add API token**.
2. Name `Academorix Ops`, permission **Editor**. Copy the token once.
3. **Infisical first:** <https://eu.infisical.com> -> environment (`staging`, then `prod`) -> path
   `/services/backend` -> add secret `SanityOpsToken`.
4. Then the repo's sync script, from the repository root (never `encore secret set` by hand):
   `pnpm academorix secrets sync-to-encore <infisical-env> <encore-types> SanityOpsToken`
   (`staging env=staging`, `prod prod`). Check names and format (no values shown):
   `pnpm academorix secrets check-secrets <env>`.
5. It reaches running code after the next deploy. Rotate by creating a new token, updating Infisical, syncing,
   then revoking the old one in Sanity.

## 3. Promotions: the approval flow

1. Ops > Website > **Promotions** -> a draft (the seeded `founding_announcement` is a draft with no start date).
2. An operator with `website` edits the words (English, Arabic, Russian), the target pages, the start and end,
   then **Submit for approval**.
3. A **different** operator opens Ops > Website > **Approvals**, reads the before / after, **Approve** (second
   factor, reason of 10-500 characters) or **Reject** (reason).
4. It goes live at its start date on the pages it targets. **Pause**, **Resume** and **End** also need the second
   factor and a reason. Editing a live promotion makes a new draft revision; the live one keeps running.
5. The announcement bar never shows on the page its own link leads to (the founding bar is hidden on `/founding`).

## 4. The price catalogue: import, approve, schedule

1. Ops > Website > **Prices** -> **Import version 1 from the price book** (an operator; nothing is imported by a
   migration). It arrives as a draft.
2. Edit the draft if needed (a new draft from the current version: **New version**), then **Submit**. The checks
   (complete, governance, charged-equals-billing, Stripe dry run) must pass.
3. A **different** operator **Approves** (second factor, reason).
4. **Schedule** an effective date: the 1st of a month at 00:00 Dubai time, at least 30 days away (all six checks).
5. Until the flag below is on, the site and billing both read the code price book.

## 5. The flag and what billing reads

`billing.catalogue.fromRecord` is ON in staging and production (OFF in development) since ACA-1543, and billing
reads the stored catalogue: plan prices (AED, SAR, USD of the Gulf book), founding offers and the trial length
(`services/platform/website/README.md`, "Billing reads the stored catalogue"). Until an operator imports and
schedules a version nothing changes: the code is charged. Rules for operators:

- A price change is dated: first of a month, 00:00 Dubai, at least 30 days away, approved by a second operator.
  Academies already subscribed keep the price they were quoted; new subscriptions and plan changes use the new one.
- The AED list price cannot be edited yet (the console and the landing still read it from the code); the draft is
  blocked with "AED price differs from ACADEMY_PLANS". SAR and USD can.
- **Never turn the flag off after a change has taken effect.** An academy pinned to the changed prices could not be
  charged (`tenancy_price_book_version_unavailable`). To undo a change, publish a new version with the old numbers.
- **The trial length is an Ops setting, 15 days by default** (`trial.days` in the catalogue, 1 to 90). A new trial
  takes the length in force when it starts and stores it (`tenant_plans.trial_days`); a running trial keeps its own
  length and its own end date. The reminders are five days before the end and the day before it (days 10 and 14 of 15;
  days 25 and 29 of 30), worked out from the trial's own stored length, so changing the setting never shifts a trial
  that is already running.
- **After a cold start with the website service down**, tenancy has never read the stored list and charges from the
  code (the same prices as the import) until its next successful read (every 30 seconds while the service answers; it
  keeps the last list it read through a later outage).
- Staging first: import, approve and schedule a version there, subscribe a test academy before and after its
  effective date, and compare the invoice with the public price book.

## 6. Pages, structure, redirects

- **Pages:** drafts are written in Sanity (**Open in editor**). Ops shows the languages, the checks and what a
  publish would change; **Publish** (second factor) makes the drafts live, **Schedule** publishes at a time,
  **Restore** turns an old version into a new draft (reason required). A publish is refused while a link reaches
  nothing, a required field is empty or a price is typed into the words.
- **Structure:** edits go to a draft of the navigation; **Publish** is refused while a link reaches nothing.
- **Redirects:** add, edit, import (CSV `from,to[,type]`). A loop cannot be saved; a repeat is refused; a chain or
  an unpublished target warns and suggests the fix.

## 6a. Add-on pages that say Live

Own domain, payroll and WPS, Shop and Operations are seeded Live by your decision of 2026-11-16, ahead of the price
book (it still says "soon"). When the build lane marks them live in the price book, the explicit override list in
`status-rule.ts` is deleted (its test reminds them).

## 7. Served from fallback

Ops > Website > **Fallbacks** lists what the public site served from a fallback in the last 7 days (the code price
book, the last known places left, English words on a page with no Arabic or Russian) plus pages Ops can see are
missing a language. Counts carry no visitor data and are kept 90 days. The two counting calls are accepted only
with the landing's edge proof; if the Worker's `EDGE_WORKER_SHARED_SECRET` binding is unset the counts stay empty.

## 8. Open items for others

- Landing (`apps/academorix/landing`): done in code. `fallback-report` sends `x-academorix-edge-proof`; the Worker needs the
  `EDGE_WORKER_SHARED_SECRET` binding (same value as `EdgeWorkerSharedSecret`). The landing does not yet send
  `redirect-hit` (the redirect reader is not in apps/academorix/landing); when it does it must send the same header.
- Provider locations for Stripe and Cloudflare are not known yet: fill them in Ops > Website > **Providers**
  (they stay in the "owner gaps" report until then).
