---
name: Academorix settings registry
description: Use when adding or changing a setting key (defineSettings), a policy value, or anything that regenerates the settings registry (pnpm settings:gen).
---
Owner decision (2026-10-18): every policy value is a setting. So a new threshold, toggle or limit is a key,
never a constant.

1. Read `packages/figentra/settings/AGENTS.md` and `README.md` (rules: declared once with `defineSettings`
   in the owning module's `settings.ts`; `secret` keys write-only; `pii` keys masked in audit; stricter-only
   layering; no product literal in the core).
2. Generator: `services/scripts/settings-gen.ts`. After a key change run `pnpm settings:gen`, then
   `pnpm settings:gen:check` (CI fails on drift). Never hand-edit the generated registry.
3. Labels and help text go through i18n in en/ar/ru (skill `academorix-i18n`).
4. A merge train re-runs `pnpm settings:gen` after merging (skill `academorix-merge-train`).
5. Spec context: `docs/specs/051-console-canonical-ux-ia/design.md` (settings IA).
