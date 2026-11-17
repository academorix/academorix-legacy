# apps/console - agent guide

## What it is

The academy management console: a Vite SPA for owners, staff and coaches, served by a Cloudflare Worker
(`worker/`) and wrapped by Tauri v2 for desktop (`src-tauri/`). It talks only to the Encore API. There is
no fixture or demo mode.

## Stack

Vite 7, React 19, React Router 7 (data mode), Refine 5, HeroUI v3 and HeroUI Pro, Tailwind v4, Better Auth
cookie session (the page never holds a token). Detail: `README.md`, `docs/standards/console-conventions.md`.

## Run and verify

```bash
pnpm --filter @academorix/console dev          # Vite on :3200
pnpm --filter @academorix/console typecheck
pnpm --filter @academorix/console lint         # oxlint plus the console's own checks (pickers, toggles, RTL, i18n, illustrations)
pnpm --filter @academorix/console test
pnpm --filter @academorix/console build        # also runs the bundle budget and the no-fixtures check
pnpm --filter @academorix/console format:check
```

## Rules from the root `AGENTS.md`

Read `/AGENTS.md` first. These rules apply here, by number:

- 1 hooks only, no `fetch` in a screen. 3 money in integer minor units. 4 writes through the `use*` mutation hooks.
- 5 persona is presentation, the server decides. 10 tenant and scope come from the session, never from input.
- 8 no secrets in the repo. 9 git and CI. 11 one UI, everywhere.
- The PII table is in `/AGENTS.md`. Read it there; never copy it into this file.
- Rule 6 (Uniwind, HeroUI Native) is the mobile app's styling rule; here the UI rule below applies.

## UI rule

`docs/standards/ui.md` is mandatory for every screen, drawer, email and PDF. A pattern that is not in it is
added there first. Also read `docs/standards/console-conventions.md` and `docs/standards/console-pr-checklist.md`.
Strings go through `@academorix/i18n`; classes are logical (`ms-`, `pe-`), never left or right.

## Where the hooks come from

`@academorix/api/react` (`packages/academorix/api/src/react/`), generated from the endpoint registry
(ADR 0018, ADR 0019). Tenant and scope come from `@academorix/tenancy` (`useTenant`, `useActiveScope`, `useCan`).
A new endpoint is registered in its service first; the hook follows from the generator. Never hand-write one.

## Ownership

The lane `console-revamp` (branch `claude/console-revamp-5e9f89`) owns the console's screens and shell.
Change a screen only with that lane, or after it hands the area back. Platform sessions may add a new file
under `src/` that a brief names, and nothing else here.
