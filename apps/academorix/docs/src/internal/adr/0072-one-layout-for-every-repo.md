# 0072 — One layout for every repo

- Status: Accepted (owner, 19 Nov 2026, relayed by the lead). Written as 0052 on 19 Nov; renumbered to 0072 on
  26 Nov because 0052 is `0052-shared-platform-packages-stay-local.md` and 0053 to 0071 are taken.
- Date: 2026-11-19
- Deciders: the owner; the lead (Academorix Launching); Claude (platform-foundations, the write-up)
- Supersedes: ADR 0051 decision 1 ("services stay flat"). ADR 0051 decisions 2 to 6 stand.
- Source: `/work/handover/REORGANISING-PLAN.md` (the lead's plan, approved by the owner); Stackra
  `structure.mdx` and `members.mdx`
- Standard: `apps/academorix/docs/src/internal/standards/repo-layout.md`

## Context

Figentra OS already follows one layout (Stackra's standard). Academorix grew its own: flat services, `lib/` folders,
tests beside their subjects, loose documents, three homes for agent setup (`.agents/`, `.claude/`, `.opencode/`),
`ci/scripts` beside `tools/ci`, and app names that collide with product words (`studio` is also Coach Studio).
Every Figentra repo (Academorix, the Hub, brand-kits, the OS) should read the same way, so a person or an agent
who knows one knows them all. ADR 0051 decision 1 kept services flat to avoid churn before launch; the owner has now
chosen one layout, done in stages so the open work of the build lanes is not broken.

## Decision

1. **Every repo follows the OS layout**, written in `apps/academorix/docs/src/internal/standards/repo-layout.md`: the root list, the unit files,
   the service, app, package and worker shapes, `<name>.<kind>.ts` with one export per file and the four-line file
   contract, tests in `__tests__/`, `index.ts` as the only barrel and never `export *`, and the repo-level homes.
   Academorix differs from the OS only in its entry files (Encore) and in keeping one migrations list per database.
2. **App renames:** `apps/operator` becomes `apps/ops`, `apps/studio` becomes `apps/cms`, `apps/web` becomes
   `apps/landing`. Package names follow the folder. Workers, hosts and cookies keep their live names until a planned
   rename.
3. **Three stages, every move by script.**
   - Stage 0, now, small pieces, no product code moves: this record and the standard; the structure check in CI as a
     report only; `.opencode/` deleted (its one importer gets its own copy first); the docs tidy; `turbo.json` to
     `turbo.jsonc`; missing `CHANGELOG.md` and `AGENTS.md`.
   - Stage 1 (apps) and stage 2 (services and packages into modules): prepared now as dry runs, applied only in a
     move window the lead calls once the base is fully green and the queue has drained; lanes pause for it. The
     owner placed the restructure before the Oryx pilot.
   - One move tool, `tools/scripts/codemods/move.mjs`, with pluggable rewrite rules (`rules/apps.mjs`,
     `rules/services.mjs`) and plans in `tools/scripts/codemods/move-plans/`. Each move is proven by an unchanged
     endpoint inventory, an unchanged generated client and green tests (`prove-move.mjs`).
4. **Kept in check:** `pnpm structure:check` reports banned folders, kind and folder mismatches, missing unit files
   and tests outside `__tests__/`; report-only until the lead makes it blocking. New units come from templates.

## Consequences

- Until the move window, open pieces keep today's paths; nothing is re-cut for the layout.
- The move window costs the lanes one pause per stage; every piece in flight after it needs a rebase, which the
  move tool's plans make mechanical (the same plan rewrites a branch's paths).
- ADR 0051 decision 5 (boundary checks, report-only) and the domain split by folder (decision 2) continue under the
  new layout.

## Open for the lead

- Where `tests/` (cross-app journeys) and `policy/` sit (not in the root list); see the standard, section 10.
