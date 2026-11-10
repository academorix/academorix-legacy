# Provider fakes and seeded previews — design brief (2026-10-14, post-launch)

Status: accepted, built (14.16, 14.25). Step 1: the override seam + `fakeSms()`. Step 2: `fakeEmail()` and
`fakeWhatsApp()`, `fakeStripe()` (`money/commerce/fake-stripe.ts`), `fakeStripeBilling()`
(`platform/tenancy/fake-stripe-billing.ts`), `fakeAi()` (`platform/ai/fake-ai.ts`), `fakeScan()`
(`platform/files/fake-scan.ts`) and `fakeCalendar()` (`academy/calendar-sync/fake-calendar.ts`) on the shared
`fakeRecorder` / `fakeCalls` (`@academorix/backend-kit/fake-recorder`); Footbar's recorded fake is
`coaching/wearables/recorded-footbar.ts`. Steps 3–5 (row 14.25): provider selection in `services/lib/provider-mode.ts`
(previews `fake`, everything else `live`, a `fake` selection outside test / preview fails at startup — tested); the
recorded inbox `test_outbox` (notifications migration 12, RLS ENABLE + FORCE, system rows for messages of no
academy) written by the preview fakes; operator-only `GET /ops/test/outbox` + `POST /ops/test/outbox/clear`
(support/test-outbox.ts); Twilio Verify faked in previews (identity/phone-verify.ts); fixed preview signing values
(`PREVIEW_SIGNING`) on every webhook; replay fixtures + the Playwright `preview` project (`tests/e2e/preview`);
self-seeding previews (tenancy/preview-seed.ts) with a preview operator account. Not faked: Didit, OCR, wallets,
Cloudflare, ZATCA, Slack and ad conversions keep their "not configured" state in a preview (no secrets there).

## Problem

SMS, WhatsApp, email, payments, AI and wearables can only be exercised end to end on staging, with real secrets.
On 2026-10-14 that meant: an empty `TwilioAuthToken`, a missing `BedrockApiKey`, and a blocked deploy — none of
which a PR could have caught. ci-gates briefs 07–10 are parked for lack of a test environment.

## The idea (Laravel's fakes, in TypeScript)

Laravel swaps a real driver for a recording fake (`Mail::fake()`, `Notification::fake()`, `Http::fake()`) and
asserts on it. We do the same at the provider seam, in two shapes:

| Shape | Where | Inspect with |
| --- | --- | --- |
| **In-process fake** | `encore test` (vitest) | assertions on the fake object |
| **Recorded inbox** | Encore preview environments (one per PR) | a test-only endpoint (Mailpit-style) + webhook replay |

## 1. In-process fakes (`encore test`)

```ts
const sms = fakeSms();                    // registers the fake for this test; restored in afterEach
await sendSessionReminder(session);
sms.assertSent({ to: guardianPhone, contains: "16:00" });
sms.assertSentCount(1);
sms.assertNothingSentTo(otherGuardian);

const stripe = fakeStripe();
stripe.failNext("card_declined");          // scripted failure, like Http::fake() returning an error
```

- **One fake per provider**: Stripe (`money/commerce/stripe.ts`, `platform/tenancy/billing-provider.ts`),
  Twilio + Unifonic (`notifications/providers/`), Meta WhatsApp (`providers/whatsapp.ts`), Resend, Bedrock /
  Anthropic (`platform/ai/config.ts` — the test engine is the precedent), Footbar, calendar sync (Google /
  Microsoft), file scanning (`platform/files/scan.ts`).
- **Seam**: the registries are static records today (`SMS_REGISTRY`). Add one override hook per registry
  (`overrideProvider(id, impl)` / `restoreProviders()`), compiled in for every environment but refusing to run
  outside `test`/preview (below). No DI container (decided in the 2026-10-14 brief review: plain lazily created objects; the
registries are the one test seam).
- **API per fake**: `assertSent(match)`, `assertNotSent(match)`, `assertSentCount(n)`, `assertNothingSent()`,
  `sent()` (typed records), `failNext(reason)` / `failWhen(match, reason)`, `respondWith(...)`.
- **Records are typed** with the provider's own request type, so a fake can't accept a payload the real
  provider would reject.
- **Lifecycle**: `afterEach` restores every override (also fixes the "spy cleanup" lane-review follow-up).
- **Not faked**: Encore pub/sub, cron and databases — `encore test` runs them for real with isolated databases,
  so tests assert on real events and rows (no `Event::fake()` / `Queue::fake()` / `RefreshDatabase`).

## 2. Seeded previews (one per PR)

- **Provider selection by environment config**: a preview's config selects the `fake` provider for every
  integration, so no secret is needed and nothing real is sent.
- **Recorded inbox**: every fake "send" is stored (`test_outbox` table: provider, channel, recipient, body,
  metadata, time). A **test-only endpoint** lists and clears it, so Playwright can read "the SMS the guardian got"
  and type the OTP from it.
- **Webhook replay**: recorded provider callbacks (Stripe `payment_intent.succeeded`, WhatsApp `delivered` /
  `read`, Twilio `failed`, Resend `bounced`, Footbar session upload) stored as fixtures and posted to the real
  webhook routes with a valid test signature — like `stripe trigger`. Same signature-verification code path as
  production; the preview's signing secret is a fixed test value set in config, not a secret.
- **Seed**: a demo academy (tenant, scope tree, staff, guardians, athletes, sessions, invoices) loaded on
  preview creation from the existing fixtures / staging seed; idempotent so a re-deploy doesn't duplicate it.
- **Unblocks**: ci-gates 07–10 (e2e on a real backend), smoke tests per PR, sales demos on a throwaway env.

## Safety rules (tested)

1. The fake providers, the override hook and the test-only endpoints refuse to run unless
   `appMeta().environment.type` is `test` or the environment is a preview. Selecting `fake` in staging or prod
   fails at startup — a test proves both.
2. Test-only endpoints are `auth: true` + a platform-operator check, never `expose`d without auth.
3. Fixtures and recorded webhooks contain fake data only (no real phone numbers, emails or tokens).
4. The recorded inbox is per tenant (RLS ENABLE + FORCE) like every other tenant table.

## Order

Step 1 (override seam + `fakeSms()`) is in `services/platform/notifications/providers/`. Steps 2–5 (the other
fakes, `fake` provider selection + recorded inbox + test-only endpoints, webhook replay fixtures, preview seeding
with Playwright) are row 14.25 in `REMAINING-TASKS.md`.

## Open questions

- Do Encore preview environments per PR fit the plan and its cost? (Encore partnership 14.9.)
- Preview environments need GitHub Actions working (13.14) or the self-hosted runner (13.13).
