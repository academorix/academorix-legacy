# Release smoke checklist and go / no-go

Run before every production release (staging first, then prod). Moved from the retired
`docs/plans/launch-week.md`; the release work itself is `REMAINING-TASKS.md` row 1.16.

## Smoke checklist (staging, then prod)

- Web: `/en`, `/ar` render; `/en/pricing` 200; unknown locale 404; OG image 200; share link `/s/<token>`.
- Console: sign-up → academy → branch → invite staff; athlete + guardian; schedule a session; attendance;
  invoice + Stripe **test** payment; medical status (no clinical detail for coaches); safe pickup code;
  AI panel answers (Bedrock); ⌘K; Arabic RTL pass on 5 key pages; dark mode.
- Messaging: test SMS (Twilio; staging token: row 18.15) and email (Resend) from the console; delivery log shows both.
- Mobile (staging build): sign-in, coach today, guardian child view, push received.
- Realtime: two consoles, one change → the other refreshes.

### Running the smoke suite

`tests/e2e/smoke` runs against deployed environments (no servers started). Set these in your shell
or CI secrets (names only, never commit values): `SMOKE_WEB_URL`, `SMOKE_CONSOLE_URL`,
`SMOKE_API_URL`, `SMOKE_USER_EMAIL`, `SMOKE_USER_PASSWORD`, `SMOKE_COACH_EMAIL`,
`SMOKE_COACH_PASSWORD`. A missing one fails the run at once and names it. Optional: `SMOKE_ACADEMY`
(academy picker name, default "Smoke"); `SMOKE_DOCS_URL` (the help centre, for example
`https://help.academorix.com`) and `SMOKE_SITES_URL` (a published academy site page): with them the
link-preview checks (`og-images.spec.ts`) cover those apps too, without them those tests skip. Those
checks read the served HTML like a scraper: every app's `og:image` must be an absolute address that
answers 200 as an image; the console's and the help centre's must be the 1200 x 630 PNG card with
its size, alt text and `summary_large_image` (a relative or missing one shows a blank file icon in
X, WhatsApp and Slack).

- Staging, read-only: `pnpm --filter @academorix/e2e smoke:staging`
- Staging with writes (dedicated smoke tenant only): `SMOKE_ALLOW_WRITES=1 pnpm --filter @academorix/e2e smoke:staging`
  also runs the `@mutating` spec (sign-up, invoice; Stripe test payment and SMS/email sends are `fixme`).
- Prod: `pnpm --filter @academorix/e2e smoke:prod` (never runs `@mutating`).

## Go / no-go (signed by the owner before each release)

- Staging + prod on the same green commit; no open P0/P1 findings.
- Secrets present in prod (names), SMS + email + push verified in prod.
- Rollback rehearsed (rollout id known); backups present.
- Stores: TestFlight build available; Play internal track live (or a decision to launch web-first).

| Release | Commit | Decision (go / no-go) | Signed by | Date |
| --- | --- | --- | --- | --- |
| v1.0.0 | | | | |

Record the rollback targets for the release in its notes (`docs/releases/<version>.md`, "Release record").
