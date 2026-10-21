# 0008 — Sentry for errors and crashes in the mobile app

- Status: Accepted
- Date: 2026-10-11
- Deciders: the owner ("apply all recommendations", 2026-10-11); TASKLIST L.29 / M.10
- Refines: `apps/mobile/AGENTS.md` PII table (no new personal data), `REMAINING-TASKS.md` 18.x (Sentry
  projects + DSNs already provisioned)

## Context

The app had no crash or error reporting: a failed theme apply only wrote `console.warn`
(`INTEGRATION(error-tracker)` in `apps/mobile/lib/appearance.ts`), and native crashes in TestFlight /
Play were visible only through the stores' consoles. Sentry projects and DSNs were already set up by the
owner (Infisical, EAS `EXPO_PUBLIC_SENTRY_DSN`). The audience includes children, so whatever leaves the
phone must carry no personal data.

## Decision

1. **SDK.** `@sentry/react-native` `~7.11.0` (the version Expo SDK 57 lists in
   `bundledNativeModules.json`), initialised in `apps/mobile/lib/error-reporting.ts`; the root layout
   is wrapped with `Sentry.wrap` (native crash handlers + error boundary). Handled errors go through
   `reportError(error, { area, … })` with value-free tags only.
2. **Configuration, not a secret.** `EXPO_PUBLIC_SENTRY_DSN` is public configuration (a DSN can only
   submit events) set per EAS environment. Without it nothing is initialised and `reportError` logs in
   development only.
3. **No personal data.** `sendDefaultPii: false`, no user, no screenshots, no view hierarchy, no session
   replay; breadcrumbs keep navigation only (console and network breadcrumbs carry messages and URLs).
   Tags: environment and the EAS update id. **No performance tracing** (`tracesSampleRate: 0`): HTTP
   spans name the full request URL, which carries path ids (`ath_`, `per_`) and query strings.
4. **Source maps.** `metro.config.js` uses `getSentryExpoConfig` (debug ids). The Expo config plugin
   `@sentry/react-native/expo` — which uploads source maps from the native build — is added by
   `app.config.ts` only when `SENTRY_AUTH_TOKEN` is present (an EAS secret, sensitive visibility, with
   `SENTRY_ORG` / `SENTRY_PROJECT`), so local and preview builds never fail on the upload.

## Consequences

- Crashes and handled errors from staging / production builds reach Sentry with symbolicated stacks
  once the owner adds `SENTRY_AUTH_TOKEN`, `SENTRY_ORG` and `SENTRY_PROJECT` to the EAS environments.
- A new native module: the next store build must be a full EAS build (not an OTA update).
- If the app is ever offered to under-13s, Sentry's Families-policy status is checked first (L.25).

## Amendment 2026-10-18 (owner decision: Sentry EU org, free plan)

- **One Sentry org in the EU region** (`*.de.sentry.io` ingest), free plan, three projects:
  `academorix-mobile` (`EXPO_PUBLIC_SENTRY_DSN`), `academorix-console` (`VITE_SENTRY_DSN`, browser and
  desktop) and `academorix-web` (`NEXT_PUBLIC_SENTRY_DSN`, landing). The same rules as decision 3 apply
  to all three: `sendDefaultPii: false`, user / cookies / headers / bodies / query strings scrubbed in
  `beforeSend`, no tracing, **no session replay anywhere** (so none on medical or safeguarding routes),
  navigation breadcrumbs only.
- **Tags:** `environment` (`APP_ENV`, `VITE_APP_ENV`, `NEXT_PUBLIC_APP_ENV`) and `release`
  (native app version on mobile plus the EAS update id tag; `VITE_APP_VERSION` on the console;
  `NEXT_PUBLIC_APP_VERSION` on the landing).
- **IP storage off:** each project's "Prevent Storing of IP Addresses" is turned on by the owner;
  `sendDefaultPii: false` alone does not stop Sentry inferring the IP from the request. The store
  declarations (`apps/mobile/store/APP-PRIVACY.md`, `PLAY-CONSOLE.md`) depend on it.

## Revival trigger

Revisit if the Families policy (L.25) rules Sentry out, or if Expo's own crash reporting covers JS
errors with source maps.
