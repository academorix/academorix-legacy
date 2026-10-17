# Launch week — v1.0 on Monday 2026-10-19

Owner decision (2026-10-11, kept): freeze after the current batch, ship v1.0, then v1.1. This file is the
resume point after any break: check each blocker's live state, then continue the current day.
Updated 2026-10-14.

## Blockers (owner unless noted)

| # | Blocker | Check | Unblocks |
| --- | --- | --- | --- |
| B1 | ~~Encore linked to the legacy repo~~ — **re-linked to `figentra/academorix` by the owner 2026-10-14.** Prove it with a staging deploy of a recent main commit (e.g. `e6a0f521`). Note: encore-cloud `source_log` only lists deployed commits. | the SHA is offered in the deploy picker | every staging/prod deploy |
| B2 | **GitHub Actions** fails at startup (org billing / spending limit). | `gh run list` shows a real run | CI on GitHub, automatic staging deploy on merge |
| B3 | `TwilioAuthToken` empty in staging. Save the Auth Token in Infisical `staging:/services/backend`, run `bash tools/scripts/secrets/sync-to-encore.sh staging env=staging TwilioAccountSid TwilioAuthToken`, expect `set … (no "empty")`. | encore-cloud `secret_list` updated_at | SMS |
| B4 | Mobile stores: Play service account + `ANDROID_CERT_SHA256`, FCM V1 key, EAS credits, App Store Connect key rotation (`docs/runbooks/mobile-release.md`). | runbook checklist | store builds |
| B5 | Prod secrets: Microsoft (calendar/sign-in), `ZatcaCredentialKey`, `CloudflareCustomHostnameToken`; delete unused `IntercomToken`; verify values (`docs/runbooks/integrations-and-secrets.md`). | `node tools/scripts/secrets-doctor.mjs` (names only) | prod deploy |

Deploy path without Actions: `docs/staging.md` → "Manual deploy (Actions down)" (backend by commit hash in the
Encore dashboard; console with Wrangler). 2026-10-14 18:11 UTC: staging backend + console on `1166b6a`
(rollout `roll_2234n3cb0mg25t32qlv0`, Worker version `55435604…`); landing still on its previous build.

## Day by day

### Wed 14 (today)
- [x] Batch 1 merged (#108); docs and plans (#109–#112).
- [x] B1 Encore re-linked; Expo connected to figentra/academorix (base directory `apps/mobile`); Expo stays on the academorix org.
- [x] Batch 2 merged (#113).
- [ ] B2, B3 (owner).

### Thu 15 — staging
- [ ] Deploy main to staging (Actions or dashboard), watch the rollout (encore-cloud `rollout_get`).
- [ ] Smoke test staging (checklist below); log findings in this file.
- [ ] Fix findings: Claude/Sonnet only, one PR per finding, local gate, merge, redeploy.
- [ ] Mobile: EAS build against staging → TestFlight + Play internal (after B4).

### Fri 16 — prod readiness
- [ ] B5 done; secrets-doctor clean for prod (names only).
- [ ] Rollback plan written down: previous rollout id per env; database backups confirmed in Encore Cloud.
- [ ] Deploy prod (same commit as the green staging smoke), smoke prod read-only + one real test academy.
- [ ] Cloudflare: console + landing to prod.

### Sat 17 — buffer
- [ ] Fix-only. Store review status. Sentry/Encore alerts reviewed.

### Sun 18 — go / no-go
- [ ] Final prod smoke; go/no-go checklist below signed by the owner.
- [ ] Tag `v1.0.0`, changelog.

### Mon 19 — launch
- [ ] Announce; watch errors, rollouts, SMS/email delivery logs, Stripe; hotfixes only.

### Tue 20 — v1.1 starts
- [ ] Structure Wave B (scripted move).
- [ ] Review + merge held lanes: comms (13), settings (10), console-structure (11), backend-privacy-realtime (2),
      console-kit-adoption (1); redo coach-studio brief 24 with its review notes; failed briefs (comms 13,
      kit-adoption 02, backend 27, kit-standard 20).
- [ ] i18n check: reject duplicate keys.
- [ ] Post-launch tracks: workflows (14.15) → messaging fallback (13.2); provider fakes (14.16).

## Smoke checklist (staging, then prod)

- Web: `/en`, `/ar` render; `/en/pricing` 200; unknown locale 404; OG image 200; share link `/s/<token>`.
- Console: sign-up → academy → branch → invite staff; athlete + guardian; schedule a session; attendance;
  invoice + Stripe **test** payment; medical status (no clinical detail for coaches); safe pickup code;
  AI panel answers (Bedrock); ⌘K; Arabic RTL pass on 5 key pages; dark mode.
- Messaging: test SMS (Twilio, after B3) and email (Resend) from the console; delivery log shows both.
- Mobile (staging build): sign-in, coach today, guardian child view, push received.
- Realtime: two consoles, one change → the other refreshes.

### Running the smoke suite

`tests/e2e/smoke` runs against deployed environments (no servers started). Set these in your shell
or CI secrets (names only, never commit values): `SMOKE_WEB_URL`, `SMOKE_CONSOLE_URL`,
`SMOKE_API_URL`, `SMOKE_USER_EMAIL`, `SMOKE_USER_PASSWORD`, `SMOKE_COACH_EMAIL`,
`SMOKE_COACH_PASSWORD`. A missing one fails the run at once and names it. Optional: `SMOKE_ACADEMY`
(academy picker name, default "Smoke").

- Staging, read-only: `pnpm --filter @academorix/e2e smoke:staging`
- Staging with writes (dedicated smoke tenant only): `SMOKE_ALLOW_WRITES=1 pnpm --filter @academorix/e2e smoke:staging`
  also runs the `@mutating` spec (sign-up, invoice; Stripe test payment and SMS/email sends are `fixme`).
- Prod: `pnpm --filter @academorix/e2e smoke:prod` (never runs `@mutating`).
- Both run `smoke/journeys.spec.ts` (row 1.4): the screens of the eight launch journeys
  (register→pay, RSVP→attendance, pickup, refund, transfer, payroll, booking, announcement) in
  English and Arabic, at desktop (`smoke`) and phone width (`smoke-phone`). Read-only; the
  write-through flows run locally (`test:journeys`, `e2e:console`) against the seed.

## Go / no-go (Sun 18)

- Staging + prod on the same green commit; no open P0/P1 findings.
- Secrets present in prod (names), SMS + email + push verified in prod.
- Rollback rehearsed (rollout id known); backups present.
- Stores: TestFlight build available; Play internal track live (or a decision to launch web-first).
