# 0016 — Provider fakes: recording fakes at the provider registries, recorded inbox on previews

- Status: Accepted (step 1 built: `services/platform/notifications/providers/fake-sms.ts`)
- Date: 2026-10-17
- Deciders: owner (brief accepted 2026-10-14); drafted by Claude
- Design brief: [`docs/plans/provider-fakes.md`](../plans/provider-fakes.md) · rows 14.16 (done), 14.25

## Context

SMS, WhatsApp, email, payments, AI, wearables, calendar sync and file scanning can only be exercised end to end on
staging with real secrets. On 2026-10-14 an empty `TwilioAuthToken` and a missing `BedrockApiKey` blocked a deploy
that no PR could have caught, and the e2e CI gates are parked for lack of a test backend.

## Decision

1. **Laravel-style recording fakes, one per provider**, at the existing provider registries (`SMS_REGISTRY` and
   its siblings) through one override seam per registry: `overrideProvider(id, impl)` / `restoreProviders()`,
   restored in `afterEach`. API: `assertSent`, `assertNotSent`, `assertSentCount`, `assertNothingSent`, `sent()`,
   `failNext`, `failWhen`, `respondWith`. Records are typed with the provider's own request type.
2. **No DI container.** Packages export plain, lazily created objects; the registries are the one test seam.
3. **Not faked**: Encore pub/sub, cron and databases — `encore test` runs them for real with isolated databases.
4. **Previews (one per PR) select a `fake` provider by environment config**, so they need no secret and send
   nothing real. Fake sends land in a **recorded inbox** (`test_outbox`, tenant-owned, RLS ENABLE + FORCE) read
   and cleared through operator-only, `auth: true` test endpoints so Playwright can read "the SMS the guardian got".
5. **Webhook replay** posts recorded provider callbacks to the real webhook routes with a valid test signature —
   the production verification path, with a fixed test signing value from preview config.
6. **Fail closed outside test/preview.** Fakes, the override seam and the test endpoints refuse to run unless the
   environment is `test` or a preview; selecting `fake` in staging or production fails at startup. Both are
   tested.

## Consequences

- Notification, payment and AI flows become assertable in `encore test` without secrets; e2e gates can run
  against a seeded preview.
- Every new provider integration ships with its fake.
- The override seam is compiled into every environment, so the environment guard is the safety boundary and must
  stay tested.
- Fixtures and recorded webhooks carry fake data only.

## Rejected

- A DI container to swap providers (more machinery than one registry seam; fights Encore's static parsing).
- `vi.mock` of provider modules per test (brittle, no shared assertions, no typed records).
- Sandbox accounts at each provider for CI (still needs secrets; slow; rate-limited).

## Revival trigger

Revisit if Encore ships per-environment service mocking, or if preview environments per PR prove too costly
(14.9) — then the recorded inbox moves to a single shared test environment.
