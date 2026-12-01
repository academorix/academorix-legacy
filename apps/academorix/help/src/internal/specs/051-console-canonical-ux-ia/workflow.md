# Spec 051 — Workflow

How a spec 051 task (a row in `cbc6fc6270:docs/history/REMAINING-TASKS.md` (`cbc6fc6270:docs/history/REMAINING-TASKS.md`): 12.26–12.36, 15.40) goes from open to committed. It follows
[ADR-0001](../../adr/0001-delegation-to-opencode.md) (the law; the older `docs/delegation.md` no longer exists).

```text
task (cbc6fc6270:docs/history/REMAINING-TASKS.md row)
  │  Claude: is the design closed? (design.md names every file and decision)
  │     no  → write the decision into design.md first
  ▼
owner?
  ├─ Claude ──► implement in this session ──────────────────────────┐
  └─ GLM ────► brief docs/briefs/051/<id>-<slug>.md (TEMPLATE.md)    │
               node tools/scripts/delegate.mjs --agent <name> \      │
                 --brief docs/briefs/051/<file> --dry-run            │
               node tools/scripts/delegate-queue.mjs <briefs…>       │
               (≤ 2 runs, load ≤ 10; logs in .agents/briefs/logs)    │
               Claude reads the log + diff vs "may touch" ───────────┤
                                                                     ▼
                     gates: console typecheck · lint · test (+ task Verify)
                     review: platform-reviewer checklist (console-pr-checklist.md)
                                                                     ▼
                     stage explicit paths · commit "feat(console): … (051 task N)"
                     delete the row in the same PR
```

## Agents

| Agent | Use for | Never |
| --- | --- | --- |
| `console-builder` | `apps/academorix/console` screens and platform primitives | services, mobile, deps |
| `service-builder` | an Encore service change (`services/<name>`) with tests | UI, migrations not in the brief |
| `mobile-builder` | `apps/academorix/mobile` (Expo, HeroUI Native, Uniwind) | console, services |
| `test-engineer` | Playwright (`apps/academorix/journeys`), `encore test`, isolation tests | product code beyond test ids |
| `platform-reviewer` | the checklist pass on a diff, report only | editing files |

Source files are `.claude/agents/<name>.md`. `pnpm academorix agents sync` writes the opencode twins, and
`node tools/scripts/agents-sync.mjs --check` fails on drift.

## Batch runs

```bash
node tools/scripts/delegate-queue.mjs --agent console-builder docs/briefs/051/1.8-nav-kind.md docs/briefs/051/1.14-page-header.md
```

The queue runs briefs one after another (or `--parallel 2`). It stops on the first non-zero exit
unless you pass `--keep-going`, and prints one line per brief with the exit code and log path. It
never commits. The dispatcher reviews the output and commits.

## The loop

```bash
node tools/scripts/delegate-loop.mjs docs/briefs/051/loop-phase1-2.json [--from-wave N] [--fix-attempts 2] [--dry-run]
```

A plan file lists waves of briefs, the verify commands and the reviewer agent. For each wave the
loop:

1. Dispatches the briefs (≤ 2 at a time, through `delegate-queue.mjs`, which waits out the load
   and concurrency caps instead of failing).
2. Runs every verify command once the wave is done. Briefs in a wave touch disjoint files; a file
   that two briefs need goes in different waves.
3. On red, writes a fix brief under `.agents/briefs/fix/` (the failures, plus the union of the
   wave's "may touch" lists; it may never weaken a check) and dispatches it, up to
   `--fix-attempts` times. If verify is still red, the loop stops.
4. On green, runs `platform-reviewer` over each brief and records PASS or BLOCK.

The summary goes to `.agents/briefs/logs/loop-<plan>.md`. The loop never commits. The dispatcher
reads the BLOCKs, removes out-of-scope edits, runs `pnpm verify`, and commits explicit paths.

## Phase gate

At the end of a phase: `pnpm verify`; `pnpm --filter @academorix/journeys test -- console`; screenshots
in light, dark, RTL and phone; [console-pr-checklist.md](../../standards/console-pr-checklist.md) ticked in the PR body; the human signs
off; and the gate's row is deleted from `cbc6fc6270:docs/history/REMAINING-TASKS.md`.
