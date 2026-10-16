# 0012 — Error tracking in the console and the landing (Sentry, no personal data)

- Status: Accepted
- Date: 2026-10-16
- Deciders: REMAINING-TASKS 1.3 (owner already chose Sentry for mobile in ADR 0008; projects
  `academorix-console` and `academorix-web` are declared in each `figentra.yaml`)
- Refines: ADR 0008 (same rules, now for all three clients); `AGENTS.md` PII table

## Context

Only the mobile app reported errors. A console or landing failure was visible only if a user
told us. The console holds children's data and the landing runs for anonymous visitors, so the rules
of ADR 0008 apply unchanged: whatever leaves the browser carries no personal data.

## Decision

1. **SDKs.** Console: `@sentry/react` (React 19 `onCaughtError` / `onUncaughtError` /
   `onRecoverableError` handlers on `createRoot`, the route error boundary, and the query / mutation
   caches). Landing: `@sentry/browser`, started from `instrumentation-client.ts`, reported from
   `app/[locale]/error.tsx` and `app/global-error.tsx`. The landing has no server-side SDK: its Worker
   already logs through Cloudflare observability.
2. **Configuration, not a secret.** `VITE_SENTRY_DSN` (console), `NEXT_PUBLIC_SENTRY_DSN` (landing),
   `EXPO_PUBLIC_SENTRY_DSN` (mobile) are public values set per environment. Unset, or the
   `__unset__` placeholder, means nothing is initialised.
3. **One scrub for all three.** `scrubErrorEvent` / `scrubBreadcrumb` in `@academorix/analytics`
   (the redaction product analytics already uses) run in `beforeSend` / `beforeBreadcrumb`: no user,
   IP, cookies, headers, request body, extra data or server name; URLs and transactions keep the
   origin and a normalised path (`/players/:id`, no query or fragment); emails, person ids
   (`ath_`, `per_` …), ISO dates and long digit runs are redacted from every message; navigation is
   the only breadcrumb. `sendDefaultPii: false`, no replay, no tracing (`tracesSampleRate: 0`).
   The landing also drops the session and culture-context integrations (no storage, no locale / zone).
4. **Only faults are reported.** `isReportableError` (`@academorix/api/http`): a server fault
   (`internal`, `data_loss`, `unknown`, `unimplemented`) or a thrown bug is sent; permission, not-found,
   validation, conflict, rate-limit, offline, cancelled, maintenance and switched-off-service answers
   are not. Console and mobile call it from the query and mutation cache `onError`.
5. **Source maps.** Uploaded only when CI provides `SENTRY_AUTH_TOKEN` (Infisical `/ci`, listed in each
   `figentra.yaml`) and `SENTRY_ORG`; then deleted from the deployed assets. Console: `@sentry/vite-plugin`
   in `vite.config.ts`. Landing: `scripts/sentry-sourcemaps.mjs` (`sentry-cli`) after `build:cf`, with
   `productionBrowserSourceMaps` on under the same condition. Without them builds are unchanged. The
   release is the commit (`VITE_APP_VERSION`, `NEXT_PUBLIC_APP_VERSION`, set by `deploy-frontends.sh`).

## Consequences

- Production and staging builds report once a human sets the DSNs and token (runbook
  `docs/runbooks/error-tracking.md`).
- The landing's consent banner does not gate error reports: no identifier, storage or personal data is
  involved, only a scrubbed stack trace. Revisit if counsel disagrees.
- `@sentry/cli` is already allowed in `policy/licenses.yaml` (build tool); `@sentry/vite-plugin` is MIT.

## Revival trigger

Revisit if the Families policy (REMAINING-TASKS 15.3) rules Sentry out, or if the landing gains a
server-side surface worth instrumenting.
