# Platform generators: what each writes and how to check it

The generators of the platform foundations work (plan: `cbc6fc6270:docs/plans/platform-foundations-2026-11-16.md`) and the
encore-gen generator. Every one is deterministic, writes a "generated, do not edit" header, has `--check` and a test,
and its output is committed. Every check is report-only through `packages/academorix/cli/src/core/check/functions/findings.function.mjs` unless it says
otherwise; `pnpm academorix check repo` runs them all and never blocks.

**Not on the base yet.** This runbook is written for the whole platform foundations work. Some commands and files it
names arrive in a later step of the train (the tools step with the service conversions) and do not exist where this
page lands: `pnpm api:services`, `pnpm academorix gen ai-tool-table`, `pnpm gen:contract-part` and its `:check`,
`pnpm new:service`, `pnpm new:endpoint` and `tools/scripts/codemods/move-domain.mjs`. Each one is marked "(later)"
below; skip a marked command until its step has landed.

## Order when you regenerate

A later generator reads an earlier one's output, so after a change to services run them in this order:

1. `pnpm academorix api inventory` (writes `apps/e2e/src/__tests__/api/inventory.json`)
2. `pnpm academorix api catalogue` (`apps/academorix/docs/src/internal/api/actions.json`; refuses to write while a row is unread or a permission or audit
   count falls: regenerate the inventory first, or pass `--allow-drop` for a real drop)
3. `pnpm academorix events catalogue`, `pnpm api:services` (later), `pnpm academorix gen measures`, `pnpm academorix gen field-classes`,
   `pnpm academorix gen addon-facts`, `pnpm academorix gen ai-tool-table` (later), `pnpm academorix gen id-types`
4. `cd services && node scripts/gen-client.mjs` (the typed Encore client)
5. `pnpm --filter @academorix/api gen:contract` (the contract client), then `pnpm gen:contract-part:check` (later)
6. `pnpm academorix gen hooks --check`, and from `packages/academorix/api`: `pnpm academorix check query-keys src`
7. `pnpm academorix gen service --all --check`
8. `pnpm academorix api compat --base HEAD` (zero wire differences expected) and `pnpm academorix check repo`

## The generators

| Command | Writes | Check |
| --- | --- | --- |
| `pnpm academorix api catalogue` | `apps/academorix/docs/src/internal/api/actions.json`: one row per endpoint with permission, risk, idempotency, audit, resource, app, live, sensitive, tool; declared rows read through `readService` | `pnpm academorix api catalogue --check` |
| `pnpm academorix api compat` | nothing; compares the catalogue with a base (`--base <ref>` or `apps/academorix/docs/src/internal/api/baseline/release.json`) | its own exit code, report-only findings |
| `pnpm academorix events catalogue` | `apps/academorix/docs/src/internal/api/events.json`: topics, subscriptions, cron jobs, webhook events (from `services/platform/webhooks/declared-events.ts`) | `pnpm academorix events catalogue --check` |
| `pnpm api:services` (later) | `apps/academorix/docs/src/internal/api/services.md`: the service map | `pnpm api:services:check` |
| `pnpm academorix gen measures` | `apps/academorix/docs/src/internal/api/measures.json`: handler size, ceremony, casts, duplication; fails on unmeasured handlers | `pnpm academorix gen measures --check` |
| `pnpm academorix gen field-classes` | `apps/academorix/docs/src/internal/privacy/field-classes.json` from each service's `field-classes.ts`; a floor of services | `pnpm academorix gen field-classes --check` |
| `pnpm academorix gen addon-facts` | `apps/academorix/docs/src/internal/api/addons.json`: facts of each add-on's services | `pnpm academorix gen addon-facts --check` |
| `pnpm academorix gen ai-tool-table` (ACA-2721) | `services/academorix/assistant/src/modules/assistant/generated/tool-table.ts` from `apps/academorix/docs/src/internal/api/mcp-manifest.json`: every eligible tool with its output allow-list, AI permission and connector scope, all off (flag `ai.tools.generated` off in production, each academy's `ai.tools.generated.on` empty); `--evals` adds a case per new tool to `services/academorix/assistant/src/modules/assistant/evals/generated/tool-cases.json` | `pnpm academorix gen ai-tool-table --check` |
| `pnpm academorix gen legal` | `apps/academorix/landing/src/constants/marketing/content/docs/legal-v1.generated.ts` and `ar/legal-v1.generated.ts` from `apps/academorix/docs/src/internal/policies/legal/v<CURRENT>`; the check also proves every version's SHA256SUMS and that the frozen v1.0 renders byte for byte what production served (every train, `packages/academorix/cli/src/core/scripts/ci/full-checks.sh`) | `pnpm academorix gen legal --check` |
| `pnpm academorix gen id-types` | `packages/academorix/domain/src/core/generated/id-types.ts` | `pnpm academorix gen id-types --check` |
| `pnpm gen:contract-part` (later) | the generated contract parts of `@academorix/api` and their route tables, from the catalogue plus `tools/scripts/data/contract-parts/<domain>.json` | `pnpm gen:contract-part:check` |
| `pnpm academorix agents sync` | `.claude/agents` from `.agents/agents` (roles with `status: used`) and `.agents/claude/agents`; `.claude/skills`, `.claude/settings.json` and `.claude/launch.json` from `.agents` (see `.agents/README.md`) | `pnpm academorix agents check` |
| `pnpm academorix gen service <service>` (encore-gen) | a declared service's `api.ts`, `encore.service.ts`, `db.ts`, `orm.ts`, `cache.ts`, `audit-publish.ts`, `support-recorder.ts`, `erasure.ts` and the generated topics, subscriptions and cron | `--all --check`; `--surface` prints what Encore reads |

## Scaffolds and codemods

- (later) `pnpm new:service <group>/<name>` and `pnpm new:endpoint <service-dir> <name> --kind action|query ...`: write
  declarations (per-action files) and run gen-service; see `apps/academorix/docs/src/internal/standards/modules.md`.
- A declared service's `src/service.declaration.ts` is the source of truth: edit it (or its per-action files),
  then run `pnpm academorix gen service <service>`. The codemod that converted hand-written services to
  declarations is retired (ACA-2841); a hand-written endpoint moves to a declaration by hand, one service per commit.
- `pnpm academorix codemod declaration-to-actions <service> --write` (encore-gen): a single-file
  `service.declaration.ts` to per-action files, hash unchanged.
- (later) `node tools/scripts/codemods/move-domain.mjs` (dry run by default): the `@academorix/domain` folder split; applied by
  the build lane at a quiet merge point.

## Report-only checks registered in `pnpm academorix check repo`

`addon-manifest`, `agents-sync`, `ai-tool-table`, `api-catalogue`, `boundaries`, `events-catalogue`,
`field-classes`, `measures`, `service-shape`, the cast baseline and flag expiry, among others: the list is `CHECKS` in
`packages/academorix/cli/src/core/scripts/check/repo-check.script.mjs`. None blocks; the build lane decides when one does.
