# Brief: offline-banner

|             |                        |
| ----------- | ---------------------- |
| Agent       | `build`                |
| Spec / task | docs/plans/glm-week.md |
| Date        | week of 2026-10-05     |

## Goal

When the device is online but the API is unreachable, console and mobile say "Can't reach Academorix right now — some settings may be out of date" instead of "You're offline"; the offline wording appears only when the device itself is offline.

## Read first (absolute paths, in this order)

- {{WT}}/AGENTS.md
- {{WT}}/apps/console/src/components/config-gate.tsx
- {{WT}}/apps/mobile/lib/config.ts

## Files you may touch

- {{WT}}/apps/console/src/components/config-gate.tsx
- {{WT}}/apps/mobile/app/_layout.tsx
- {{WT}}/apps/mobile/lib/
- {{WT}}/apps/mobile/components/
- {{WT}}/packages/i18n/locales/en.json
- {{WT}}/packages/i18n/locales/ar.json
- {{WT}}/packages/i18n/locales/ru.json

## Files you must not touch

- `package.json` dependencies, `pnpm-workspace.yaml`, `pnpm-lock.yaml`, `tools/**`, `.agents/**` (except reading your brief), `.mcp.json`, `apps/web/next-env.d.ts`, `apps/mobile/uniwind-types.d.ts`, every file not listed above.

## Steps

1. Console `config-gate.tsx`: `OfflineBanner` receives whether the browser is online (`useBrowserOnline()` already exists in the file). Online → key `console.config.unreachable` ("Can't reach Academorix right now — some settings may be out of date."); offline → the current offline text, moved to keys `console.config.offline` / `console.config.offlineCached`.
2. Mobile: find the "Limited mode — you're offline" banner (`grep -rn "Limited mode" apps/mobile` or the key that holds it) and apply the same rule using `@react-native-community/netinfo` if it is already a dependency, otherwise `expo-network` if already a dependency; if neither is installed, use the existing network state hook in the app (grep `useNetwork|isConnected`). Keys under `mobile.config.*`.
3. Add the keys in en, ar (MSA) and ru.

## Standards (copy; do not shorten)

Follow `AGENTS.md` rules: screens use hooks from `@academorix/api/react` only; wording from
`sport(key)` / `terminology()`; money in integer minor units; writes through `use*` mutation hooks; Uniwind
classes and theme tokens; no secrets in any file, test, log or comment; sentinel values
`sentinel-<topic>-<hex>-never-printed`. Never run any git command that writes. Never read `.env*` or
`.secrets*`. One pnpm command at a time. Every tenant query has an explicit `tenant_id` predicate as well as
running inside `withTenant` (Encore's build database role bypasses RLS). No `TODO`, no placeholder text, no
skipped tests: finish every step or report exactly which step failed and why.

## Verify (one at a time, all must exit 0)

pnpm --filter @academorix/console typecheck
pnpm --filter @academorix/mobile typecheck
node packages/figentra/i18n/scripts/check.mjs

## Report

Files changed and the new keys.
