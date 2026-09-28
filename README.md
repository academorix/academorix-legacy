# Academorix

Sports-academy platform: one role-aware mobile app for **coaches, families and athletes**,
then a landing page, an academy console, and an Encore.ts backend.

```text
apps/mobile          Expo 57 · Expo Router native tabs · HeroUI Native (+Pro) · Uniwind Pro · TanStack Query
packages/domain      @academorix/domain — types, Sport Registry, state machines, money (no runtime deps)
packages/api         @academorix/api — AcademorixClient interface, fixture adapter, /react hooks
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

Screens only talk to `AcademorixClient` through the hooks in `@academorix/api/react`. The fixture
adapter (`@academorix/api/fixtures`) is a realistic academy — **Elite Sports Academy**, Dubai,
AED — generated relative to today, and it enforces the same rules the backend will: persona
scoping, payer-only billing (one payer per membership), coach-only attendance with optimistic
locking, the RSVP state machine, reminder throttling and idempotent writes.

Demo accounts (email only, no password): `sara@`, `khalid@`, `omar@`, `lina@elite.academy`,
`zain@student.elite.academy`.

## Sport-agnostic

Never branch on a sport's name. Terminology (Match / Meet / Grading), capabilities, scoring and
the player-card attribute set come from `sport(key)` in `@academorix/domain`; unknown sports fall
back to `generic`.

See `TASKS.md` for the build plan and progress.
