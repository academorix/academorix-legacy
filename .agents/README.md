# `.agents/` — the source of truth for every AI artifact

One canonical tree, projected into each assistant's own directory. Edit here; never edit the
projection.

```
.agents/
├── skills/      invocable skills          → symlinked
├── agents/      subagents, models pinned  → symlinked
├── templates/   skeletons the skills fill → symlinked
├── specs/       work product              → symlinked
├── hooks/       guard/format hooks        → symlinked
└── rules/       always-on invariants      → GENERATED per assistant
```

## Why rules are generated, not symlinked

A symlink gives every assistant identical bytes. That is correct for skills, agents, templates and
specs. It is wrong for rules, because the same prose needs different frontmatter per assistant:

| Assistant   | Path                       | Frontmatter                                                    |
| ----------- | -------------------------- | -------------------------------------------------------------- |
| Claude Code | `.claude/rules/<name>.md`  | none                                                           |
| Kiro        | `.kiro/steering/<name>.md` | `inclusion: always \| fileMatch \| manual`, `fileMatchPattern` |
| Cursor      | `.cursor/rules/<name>.mdc` | `alwaysApply`, `globs`                                         |

So `.agents/rules/*.md` carries **neutral** frontmatter — `always`, `applies_to`, `manual` — and
[`tools/scripts/agents-sync.mjs`](../tools/scripts/agents-sync.mjs) translates it into each
assistant's dialect. Generated files open with a provenance marker; hand-editing one is detected
by `pnpm agents:check` and fails CI rather than being silently overwritten.

## Commands

```bash
pnpm agents:sync                                    # project into every detected assistant
pnpm agents:check                                   # verify; fails on drift (runs in `pnpm verify`)
node tools/scripts/agents-sync.mjs --assistant=kiro  # add an assistant that does not exist yet
node tools/scripts/agents-sync.mjs --list           # show the mapping
```

Assistants are auto-detected by directory existence. Only `.claude/` exists today; `.kiro/` and
`.cursor/` are supported and recreated on demand.

## Projection: where it stands and the decision (19 Nov 2026)

**State on this base (read from files, not from this README):**

- `tools/scripts/agents-sync.mjs` does **not** exist, and `package.json` has no `agents:sync` or `agents:check` script. The commands above describe a sync that was never brought over.
- `.claude/agents/` is a real directory with five hand-written files (`console-builder`, `mobile-builder`, `platform-reviewer`, `service-builder`, `test-engineer`), not a symlink to `.agents/agents`. `.claude/hooks` is a real directory too. Nothing checks that the two trees agree, so they can drift without CI noticing.
- `flow.config.json` (`preset: neutral`) is present; the `fflow` command is **not installed on the build box**, so what `fflow sync` would do here could not be run or verified tonight.

**Decision (proposed, for the lead):** the company layer of each role is product-neutral and belongs to Figentra, so the projection should be done by Flow's `fflow sync`, not by a second script of ours. What the repository must carry is the **contract**, not the tool:

1. `.agents/agents/*.md` is the source. A projected file in `.claude/agents/` opens with a provenance line naming its source file and the sync that wrote it, and is never edited by hand.
2. The model in a projected file comes from the role's `tier` and `.agents/models.json` (`economy`, `standard`, `frontier`), never from a model id typed in a role file.
3. A drift check compares each projected file with a fresh projection and fails with the file name. It runs in the repository check (`pnpm repo:check`) as a report-only check first, and becomes blocking only on the lead's word.
4. Only the **role** files and the **rules** project. The roster (`roster.yml`) and `ROLES.md` are read by people and by tools, and are not projected.
5. If `fflow sync` cannot be installed on the build box, the fallback is to restore `tools/scripts/agents-sync.mjs` as the README names it (copy `.agents/agents` to `.claude/agents` with the provenance line, `pnpm agents:check` for the drift) and to retire it when Flow's takes over.

**Switch-over rule:** no running lane changes to its role file, and nothing in `.claude/agents` is replaced, before the base's first green run. Until then the five hand-written files stay as they are and the role files are the written contract that lanes read.

## Roster, roles and procedures

- [`roster.yml`](roster.yml): who runs (every lane and session), as data.
- [`ROLES.md`](ROLES.md): the role files in use, the old roles and what replaces them.
- `agents/<role>.md`: one role, two layers (company, then Academorix) between marker comments.
- Procedures (`rules/`, loaded by a role when it needs them, not always on): `cutting-a-piece`, `checks-before-a-train`, `carry-over-of-an-approval`, `reading-a-failed-run`, `what-a-report-states`.

## Writing a rule

Keep it short and **true**. A wrong always-on rule is worse than no rule — it is loaded into every
session and costs tokens to mislead. Verify every claim against a real file before writing it, and
prefer a rule short enough to stay true as the repo changes.
