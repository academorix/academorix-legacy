# Brief: <slug>

|             |                                                                |
| ----------- | -------------------------------------------------------------- |
| Agent       | `<name from .opencode/agents>`                                 |
| Spec / task | `.agents/specs/<NNN>-<slug>` · task `<id>` (or "steward pass") |
| Date        | <YYYY-MM-DD>                                                   |

## Goal

One sentence. What exists when this run is done.

## Read first (absolute paths, in this order)

- /Users/akouta/Projects/academorix/AGENTS.md
- …

## Files you may touch

- `apps/<app>/...` or `packages/<pkg>/src/...` (list every folder or file; nothing else)

## Files you must not touch

- `package.json` dependencies, `pnpm-workspace.yaml`, `pnpm-lock.yaml`, `docs/**`, `tools/**`, `.agents/**`,
  `.mcp.json`, every file not listed above.
- …

## Steps

1. …

## Standards (copy; do not shorten)

Follow `AGENTS.md` rules: screens use hooks from `@academorix/api/react` only; wording from
`sport(key)` / `terminology()`; money in integer minor units; writes through `use*` mutation hooks; Uniwind
classes and theme tokens; no secrets in any file, test, log or comment; sentinel values
`sentinel-<topic>-<hex>-never-printed`. Never run any git command that writes. Never read `.env*` or
`.secrets*`. One pnpm command at a time.

## Verify (one at a time, all must exit 0)

- `pnpm --filter <workspace> typecheck`
- `pnpm --filter <workspace> test`
- `pnpm format:check`

## Report

Files added / changed / deleted; test count before and after; the tail of each verify command; deviations
from the spec with the reason; anything not done with the exact reason.
