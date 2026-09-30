---
title: Task vocabulary
description: "Every workspace member's package.json scripts must use the shared Turborepo task names (build, typecheck, lint, test, format, format:check, clean, dev) — no differently-named aliases as the only way to run a task."
always: false
applies_to: ["**/package.json", "turbo.jsonc"]
manual: false
---

# Task vocabulary

Verified against `turbo.jsonc`'s `tasks` block and every existing member's `package.json`.

Every workspace member's `package.json` `scripts` must use these exact names — Turborepo
only schedules a task it can find by name across the graph, so a differently-named script
is invisible to `pnpm build` / `pnpm verify` / `turbo run <task>`:

```
build · typecheck · lint · test · format · format:check · clean
```

`dev` is also a defined root task (`persistent: true`, `interruptible: true`) for a
long-running process — no current member defines it yet, but the name is reserved for the
first one that does (a service run with Air/wgo, or `mint dev` for a docs app).

## A member may omit a task that doesn't apply

Turborepo skips a task a member's `package.json` doesn't define — this is expected, not a
gap. The `services/py` scaffold template, for example, has no `build` script because
Python has no compiled artifact; `turbo.jsonc`'s own comment on the `build` task says so
explicitly.

## What must not happen

- Do not invent a repo-specific alias (`typecheck:strict`, `test:unit`) as the _only_ way
  to run a task — `turbo run <name>` and `pnpm <name>` must work using the names above. An
  alias may exist in addition, never instead.
- Do not add a task name to `turbo.jsonc`'s `tasks` block without also deciding its
  `cache` and `outputs` behavior — an uncached task that should be cached wastes CI time;
  a cached task whose job is to mutate files in place (like `format`) silently stops
  working on a cache hit, which is why `format` is `"cache": false` today.
