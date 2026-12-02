# Release smoke checklist and go / no-go

Run before every production release (staging first, then prod). Moved from the retired
`cbc6fc6270:docs/plans/launch-week.md`; the release work itself is `cbc6fc6270:docs/history/REMAINING-TASKS.md` row 1.16.

## Smoke checklist (staging, then prod)

- Web: `/en`, `/ar` render; `/en/pricing` 200; unknown locale 404; OG image 200; share link `/s/<token>`.
- Console: sign-up → academy → branch → invite staff; athlete + guardian; schedule a session; attendance;
  invoice + Stripe **test** payment; medical status (no clinical detail for coaches); safe pickup code;
  AI panel answers (Bedrock); ⌘K; Arabic RTL pass on 5 key pages; dark mode.
- Messaging: test SMS (Twilio; staging token: row 18.15) and email (Resend) from the console; delivery log shows both.
- Mobile (staging build): sign-in, coach today, guardian child view, push received.
- Realtime: two consoles, one change → the other refreshes.

### Running the smoke suite

`apps/e2e/src/__tests__/smoke` runs against deployed environments (no servers started). Set these in your shell
or CI secrets (names only, never commit values): `SMOKE_WEB_URL`, `SMOKE_CONSOLE_URL`,
`SMOKE_API_URL`, `SMOKE_USER_EMAIL`, `SMOKE_USER_PASSWORD`, `SMOKE_COACH_EMAIL`,
`SMOKE_COACH_PASSWORD`. A missing one fails the run at once and names it. Optional: `SMOKE_ACADEMY`
(academy picker name, default "Smoke"); `SMOKE_DOCS_URL` (the help centre, for example
`https://help.academorix.com`) and `SMOKE_SITES_URL` (a published academy site page): with them the
link-preview checks (`og-images.test.ts`) cover those apps too, without them those tests skip. Those
checks read the served HTML like a scraper: every app's `og:image` must be an absolute address that
answers 200 as an image; the console's and the help centre's must be the 1200 x 630 PNG card with
its size, alt text and `summary_large_image` (a relative or missing one shows a blank file icon in
X, WhatsApp and Slack).

- Staging, read-only: `pnpm --filter @academorix/e2e smoke:staging`
- Staging with writes (dedicated smoke tenant only): `SMOKE_ALLOW_WRITES=1 pnpm --filter @academorix/e2e smoke:staging`
  also runs the `@mutating` spec (sign-up, invoice; Stripe test payment and SMS/email sends are `fixme`).
- Prod: `pnpm --filter @academorix/e2e smoke:prod` (never runs `@mutating`).

### Before a module flag goes on

Every module flag (`MODULE_FLAGS`, `packages/academorix/api/src/core/flags.ts`) gets a staging smoke before it
is turned on for an academy in production (row 3.18a). The smoke is `apps/e2e/src/__tests__/smoke/modules.test.ts`:
as the smoke owner it opens the module's console page (not "module off"; its title, or "no access"
where the owner is kept out by design, such as safeguarding cases) and fails on any API read the page
makes that answers 5xx, fails or never settles. A test also fails when a module flag has no smoke and
no stated reason.

1. On staging, make sure the module is on for the smoke academy. Modules with `staging: false`
   (`globalIds`, `wearables`) need an operator's tenant override first.
2. Run it for the module(s) about to go on:
   `SMOKE_MODULES=bookings,payroll pnpm --filter @academorix/e2e smoke:modules`
   (without `SMOKE_MODULES` it smokes every module that is on in staging). `medicalRecords` opens the
   clearance drawer on the first incident; set `SMOKE_INCIDENT_ID` to pick one, and it skips with a
   note when the smoke academy has none.
3. Green: an operator turns the flag on (tenant override, or the pilot default in `flags.ts`). Red: the
   flag stays off and the failing read goes to the module's owner.
4. Note the run (commit, modules, result) on the flag's Linear issue.

## Go / no-go (signed by the owner before each release)

Each row needs its evidence before the owner signs. Engineering fills the evidence; the decision
and the signature are the owner's.

| Go / no-go criterion | Evidence (v1.0.0) |
| --- | --- |
| Staging + prod on the same green commit; no open P0/P1 findings. | pending: Lukas smoke |
| Secrets present in prod (names), SMS + email + push verified in prod. | pending: Lukas smoke |
| Rollback rehearsed (rollout id known); backups present. | pending: Lukas smoke (rollout ids and Worker versions recorded 2026-12-01 in `apps/academorix/docs/src/internal/release/v1.0.0.md`, "Current rollback targets"; backups / PITR: owner, row 1.1) |
| Stores: TestFlight build available; Play internal track live (or a decision to launch web-first). | pending: Lukas smoke |

| Release | Commit | Decision (go / no-go) | Signed by | Date |
| --- | --- | --- | --- | --- |
| v1.0.0 | pending: Lukas smoke | | | |

Record the rollback targets for the release in its notes (`apps/academorix/docs/src/internal/release/<version>.md`, "Release record").
