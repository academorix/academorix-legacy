# Brief: sentry-wiring

|             |                        |
| ----------- | ---------------------- |
| Agent       | `build`                |
| Spec / task | docs/plans/glm-week.md |
| Date        | week of 2026-10-05     |

## Goal

Errors from the console, the mobile app and the backend reach the Sentry projects `academorix-console`, `academorix-mobile` and `academorix-backend` (org `academorix`), with no personal data in events.

## Read first (absolute paths, in this order)

- {{WT}}/AGENTS.md
- {{WT}}/apps/console/src/main.tsx
- {{WT}}/apps/mobile/app/_layout.tsx
- {{WT}}/apps/mobile/app.json
- {{WT}}/services/lib/env-config.ts
- {{WT}}/services/platform/config/sentinel.ts

## Files you may touch

- {{WT}}/apps/console/package.json
- {{WT}}/apps/console/src/main.tsx
- {{WT}}/apps/console/src/lib/sentry.ts
- {{WT}}/apps/console/vite.config.ts
- {{WT}}/apps/mobile/package.json
- {{WT}}/apps/mobile/app.json
- {{WT}}/apps/mobile/app/_layout.tsx
- {{WT}}/apps/mobile/lib/sentry.ts
- {{WT}}/apps/mobile/metro.config.js
- {{WT}}/services/package.json
- {{WT}}/services/lib/sentry.ts
- {{WT}}/services/lib/sentry.test.ts
- {{WT}}/services/platform/config/sentinel.ts
- {{WT}}/pnpm-lock.yaml

## Files you must not touch

- `pnpm-workspace.yaml`, `tools/**`, `.agents/**` (except reading your brief), `.mcp.json`, `apps/web/next-env.d.ts`, `apps/mobile/uniwind-types.d.ts`, every file not listed above. This brief is the one exception allowed to add exactly these dependencies: `@sentry/react` (console), `@sentry/react-native` (mobile), `@sentry/node` (services).

## Steps

1. Console: `pnpm --filter @academorix/console add @sentry/react`. New `src/lib/sentry.ts` exporting `initSentry()` that calls `Sentry.init` only when `import.meta.env.VITE_SENTRY_DSN` is set, with `environment: import.meta.env.VITE_APP_ENV`, `sendDefaultPii: false`, `tracesSampleRate: 0.1`, and a `beforeSend` that deletes `event.user.email`, `event.user.ip_address`, `event.request.cookies` and every query string. Call it first thing in `main.tsx`.
2. Mobile: `pnpm --filter @academorix/mobile add @sentry/react-native`. Add the `@sentry/react-native/expo` config plugin to `app.json` with `organization: "academorix"`, `project: "academorix-mobile"`. New `lib/sentry.ts` with the same rules as the console, reading `process.env.EXPO_PUBLIC_SENTRY_DSN` and `EXPO_PUBLIC_APP_ENV`; wrap the root layout export with `Sentry.wrap` in `app/_layout.tsx`. In `metro.config.js` use `getSentryExpoConfig` from `@sentry/react-native/metro` while keeping the existing resolver changes (the `SHIMS` map) exactly as they are.
3. Backend: `pnpm --filter @academorix/backend add @sentry/node`. New `services/lib/sentry.ts`: `const dsn = secret("SentryDsn")` (from `encore.dev/config`), `initSentry()` that initialises once only when the secret is non-empty, `environment` from `envConfig()`, `sendDefaultPii: false`; export `captureError(err, ctx: { service: string; endpoint?: string })` that never adds user data. Add `"SentryDsn"` to `DECLARED_SECRET_NAMES` in `services/platform/config/sentinel.ts`. Unit test `sentry.test.ts`: `captureError` is a no-op without a DSN and strips user data.
4. No secret values in any file. The DSNs live in Infisical (`/ci`, keys `SENTRY_DSN_CONSOLE`, `SENTRY_DSN_MOBILE`, `SENTRY_DSN_BACKEND`) and EAS env `EXPO_PUBLIC_SENTRY_DSN`; a human sets `VITE_SENTRY_DSN` in the console build and `SentryDsn` in Encore.

## Standards (copy; do not shorten)

Follow `AGENTS.md` rules. No secrets in any file, test, log or comment. Never run any git command that writes. Never read `.env*` or `.secrets*`. One pnpm command at a time. No `TODO`, no placeholder text, no skipped tests.

## Verify (one at a time, all must exit 0)

pnpm --filter @academorix/console typecheck
pnpm --filter @academorix/mobile typecheck
cd services && encore gen wrappers && npx tsc --noEmit -p .
cd services && npx vitest run lib/sentry.test.ts

## Report

Files changed, the three init points, and the PII rules applied.
