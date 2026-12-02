<!--
Academorix file contract:
Purpose: Explains why each TypeScript role preset exists and which members extend it, as ADR 0526 asks of every tools/ entry.
Boundary: Documents the presets in this folder only; base.json (the shared compiler options packages and tools extend) and services/tsconfig.json are not role presets and are not covered here.
Runtime: Read by people; no tool loads it.
Governing contract: .claude/worktrees/MEMBER-STANDARD.md
-->

# TypeScript role presets

Each app's `tsconfig.json` extends exactly one preset below and carries only what its role cannot hold: its own `include`, `exclude`, `paths`. The presets repeat today's compiler options unchanged. They do not extend `base.json` (it adds `noUncheckedIndexedAccess` and `types: []`, which would change what typecheck sees) and they do not use `@stackra/typescript-config` (another custom condition, stricter flags, decorators).

- `next-app.json`: the options the three Next.js apps on OpenNext repeated, so one edit changes them all. Used by `apps/academorix/docs`, `apps/sites/sites`, `apps/academorix/landing`.
- `vite-app.json`: the options of the two Vite single-page apps with a worker. Used by `apps/academorix/ops`, `apps/academorix/venue`, `apps/oversight/oversight`.
- `expo-app.json`: Expo's base options written out, because a preset here cannot extend `expo/tsconfig.base` (this folder does not install `expo`), plus the strict flags and source condition the app already used. Used by `apps/academorix/mobile`.
- `sanity-app.json`: the Sanity Studio's options (`module: Preserve`, `jsx: preserve`). Used by `apps/academorix/cms`.

Paths and file lists in a preset resolve from the preset's own folder, so apps keep `include`, `exclude` and `paths` locally; anything that must resolve inside the app uses `${configDir}`.
