# apps/mobile - agent guide

## What it is

The one Academorix app for families, coaches and athletes (iOS and Android). It talks only to the Encore API.
There is no fixture or demo mode; a method without an endpoint answers "not available".

## Stack

Expo SDK 57, expo-router, React Native, HeroUI Native and HeroUI Native Pro, Uniwind (Tailwind classes),
TanStack Query, Sentry. Environments and the module flags ("Coming soon") are in `README.md`.

## Run and verify

```bash
pnpm --filter @academorix/mobile start         # Metro (the dev client)
pnpm --filter @academorix/mobile typecheck
pnpm --filter @academorix/mobile lint          # oxlint plus the app's own checks (route inventory, i18n literals, hex colours, RTL icons, a11y)
pnpm --filter @academorix/mobile test          # vitest
pnpm --filter @academorix/mobile format:check
```

Release steps are in `docs/runbooks/mobile-release.md` and `docs/standards/device-checklist.md`.

## Rules from the root `AGENTS.md`

Read `/AGENTS.md` first. All of rules 1 to 11 apply here, the app being the one that rules 5, 6 and 7 were
written for:

- 1 hooks only, no `fetch`. 3 money in integer minor units. 4 writes through the `use*` mutation hooks.
- 5 persona is presentation. 6 Uniwind and HeroUI Native, light and dark. 7 native feel.
- 8 no secrets. 9 git and CI. 10 tenant and scope from the session. 11 one UI, everywhere.
- The PII table is in `/AGENTS.md`. Read it there; never copy it into this file.

## UI rule

`docs/standards/ui.md` is mandatory: brand package and theming tokens only, HeroUI Native and Native Pro,
platform primitives first. No hex colours in a screen (`scripts/check-hex.mjs`), no literal strings
(`scripts/check-i18n-literals.mjs`), every pressable has an accessible label.

## Where the hooks come from

`@academorix/api/react` (`packages/academorix/api/src/react/`), generated from the endpoint registry
(ADR 0018, ADR 0019). Tenant and scope come from `@academorix/tenancy`. Routes map to module flags in
`lib/modules.ts`; the flag table is `packages/academorix/api/src/flags.ts`.

## Ownership

The mobile revamp lane owns the app's screens and navigation. Change a screen only with that lane, or after
it hands the area back. Platform sessions may add a new file that a brief names, and nothing else here.
Store listing text and signing belong to the build lane (`eas.json`, `store.config.json`).
