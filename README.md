# Academorix

Sports-academy platform: one role-aware mobile app for **coaches, families and athletes**,
then a landing page, an academy console, and an Encore.ts backend.

```text
apps/mobile          Expo 57 · Expo Router native tabs · HeroUI Native (+Pro) · Uniwind Pro · TanStack Query
apps/console         Academy console (web)
apps/web             Landing site
apps/studio          Studio
apps/pitch           Pitch
services/            Encore.ts backend (one app; services grouped by area: academy, care, coaching, comms, money, platform, insights)
packages/academorix/domain      @academorix/domain — types, Sport Registry, state machines, money (no runtime deps)
packages/academorix/api         @academorix/api — AcademorixClient interface, fixture adapter, /react hooks
```

## Run

```bash
pnpm install
pnpm verify                      # typecheck + tests, every workspace
pnpm --filter @academorix/mobile ios   # dev build on the simulator (first run: prebuild + pods)
pnpm mobile                      # Metro for an existing dev build
```

If CocoaPods fails with `Unicode Normalization not appropriate for ASCII-8BIT`, export
`LANG=en_US.UTF-8` first.

## How the app decides what to show

`GET /auth/me` returns the user's **personas** (derived from scoped grants). The app opens the
active persona's tab set — `/coach`, `/family` or `/athlete` — and a user with several (a coach
who is also a parent) switches from the profile sheet. The persona is presentation only: every
request is re-authorized on the server.

## Data

Screens only talk to `AcademorixClient` through the hooks in `@academorix/api/react`, served by the
Encore API (`services/`) in every environment — development, staging and production. Local
development loads a realistic demo academy — **Elite Sports Academy**, Dubai, AED, generated
relative to today — into the backend: `pnpm --filter @academorix/backend seed:dev` (the demo world
lives in `services/lib/seed/`; it loads locally and in the Encore development environment only,
never in staging or production).

Demo accounts (local): `reem@` (owner), `hessa@` (front desk), `daniel@` (coach console), `sara@`,
`khalid@`, `omar@`, `lina@elite.academy`, `zain@student.elite.academy` — the password is the one
you seeded with (`ACADEMORIX_DEMO_PASSWORD`), or none (magic link / `POST /dev/sign-in`).

## Sport-agnostic

Never branch on a sport's name. Terminology (Match / Meet / Grading), capabilities, scoring and
the player-card attribute set come from `sport(key)` in `@academorix/domain`; unknown sports fall
back to `generic`.

See `REMAINING-TASKS.md` for open work.
