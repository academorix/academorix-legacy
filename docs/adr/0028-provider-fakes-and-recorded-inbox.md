# 0028 — Provider fakes, a recorded inbox and webhook replay (test and preview only)

- Status: Accepted
- Date: 2026-10-16
- Deciders: REMAINING-TASKS 14.16
- Refines: `docs/plans/provider-fakes.md`, [0019](0019-rate-limit-counters-on-a-no-eviction-cache.md)
  (the `/ops/test/*` limiter), `services/lib/seed/policy.ts` (which environments may hold seed data)
- Spec: none (test infrastructure)

## Context

SMS, WhatsApp, email, push, card payments, AI, wearables, calendars and file scanning could only be
exercised end to end on staging with real secrets. On 2026-10-14 that meant an empty `TwilioAuthToken`,
a missing `BedrockApiKey` and a blocked deploy that no pull request could have caught.

## Decision

1. **One seam per provider registry, no DI container.** Each registry (`smsProvider`, `whatsappProvider`,
   `sendEmail` / `sendPush` transports, `paymentProvider`, `billingProvider`, `engineFor`, `scanProvider`,
   `footbarFetch`, `calendarFetch`) consults an override first, then the environment's mode, then the real
   adapter. The override setters (`overrideSmsProvider` …) call `assertFakesAllowed`.
2. **Laravel-style fakes in `encore test`.** `fakeSms()`, `fakeEmail()`, `fakePush()`, `fakeStripe()`,
   `fakeBilling()`, `fakeAi()`, `fakeScan()`, `fakeFootbarProvider()`, `fakeCalendar()` (WhatsApp through
   `overrideWhatsAppProvider`) share one recorder (`services/lib/fakes`): typed records,
   `assertSent` / `assertNotSent` / `assertSentCount` / `assertNothingSent`, `sent()`, `failNext` /
   `failWhen`, `respondWith` where the provider answers data. A test file calls `afterEach(restoreAllFakes)`.
   Pub/Sub, cron and databases are not faked: `encore test` runs them for real.
3. **Fakes exist only in `encore test` and PR previews.** `fakesAllowed(env)` is true for `type: "test"` and
   for an Encore ephemeral (preview) environment, never for local `encore run`, development, staging or
   production (`services/lib/fakes/env.ts`, built on the seed policy's environment classifier). Every seam,
   the preview provider selection and the test-only endpoints check it; a refusal throws
   `FakesRefusedError` or, for an endpoint, answers `not_found`.
4. **A preview selects the `fake` provider for every integration.** `fakeProvidersSelected()` is true in a
   preview: no secret is needed and nothing real is sent. Webhook signing secrets are fixed public test
   values (`services/lib/fakes/preview.ts`, `sentinel-…-never-printed`), resolved only in a preview, so the
   production verification code runs unchanged and production can never accept them.
5. **Recorded inbox.** Every message a preview's fake email / SMS / WhatsApp / push transport takes is stored
   in `notifications.test_outbox` (per academy, RLS ENABLE + FORCE; mail with no academy yet goes under the
   nil tenant; capped at 500 per academy; fake data only). `GET /ops/test/inbox` lists it and
   `POST /ops/test/inbox/clear` clears it.
6. **Signed webhook replay.** `GET/POST /ops/test/replay` lists recorded provider callbacks (Stripe
   `payment_intent.succeeded` / `account.updated`, WhatsApp `delivered` / `read` / `failed` / inbound,
   Twilio `delivered` / `failed`, Resend `delivered` / `bounced`, Footbar session) and posts one, signed
   with the preview secret, over HTTP to the real public route.
7. **Guard of the test-only endpoints** matches `/ops/seed-demo`: fakes allowed here (else `not_found`),
   per-IP rate limit, then `X-Seed-Key` in constant time against `SeedKey`.
8. **Seeded demo academy.** The existing `/ops/seed-demo` (idempotent) is the preview's seed; the demo
   world's notifications step also files one marker row in `test_outbox` per academy so the seed coverage
   check holds for the new table.

## Consequences

- A pull request can assert what a guardian was sent and replay the provider's answer without a secret.
- `encore test` suites can drop their ad-hoc stubs for the shared fakes over time.
- Open (human): Encore preview environments per PR and the CI step that runs the seed on creation depend on
  the Encore partnership and a working Actions / self-hosted runner (REMAINING-TASKS 14.9, 13.13, 13.14);
  the Playwright gates (ci-gates 07–10) point at `PREVIEW_API_URL` once those exist.
