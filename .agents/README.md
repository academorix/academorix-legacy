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

So `.agents/rules/*.md` carries **neutral** frontmatter — `always`, `applies_to`, `manual` — meant
to be translated into each assistant's dialect. **That translation is not built** (19 Nov 2026):
the copy step below copies role files only, to `.claude/agents`; nothing writes `.claude/rules`,
`.kiro` or `.cursor`, and the symlinks drawn above do not exist (`.claude/agents` and
`.claude/hooks` are real folders).

## Commands

```bash
pnpm agents:sync                              # copy the role files with status: used into .claude/agents
pnpm agents:check                             # exit 1 when a copied file differs from its source
node tools/scripts/agents-sync.mjs --list     # per role: missing, same, drift, clash (hand-written), orphan
node tools/scripts/agents-sync.mjs --write --adopt mobile-builder   # also replace a hand-written file
node tools/scripts/repo-check.mjs --only agents-sync                # the same check in the repository check
```

A copied file opens, after its frontmatter, with a provenance line; a file without it is
hand-written and is never overwritten unless named in `--adopt`. Hand-written files that may stay
are listed under `copy.hand_written` in `roster.yml`. **Blocking** (the lead's verdict, 19 Nov): a
copy that differs, a copy whose source is gone, a used role without a tier or with a description
that is not strict YAML (quote it), and, once any copy exists, a missing copy and a hand-written
file that is not listed (a stripped provenance line looks exactly like one). Every role named under `roles:` in the roster must be `status: used` or `status: proposed`
(anything else fails); a proposed role that a running seat names is a warning that names the seat.
Before the first copy only information is reported, so the check is quiet until the switch-over. Without the `yaml`
package the check and `pnpm agents:check` fail; they never skip. `pnpm agents:check` runs inside
`pnpm verify`. Run `pnpm agents:sync` only after the base's first green run.

## Projection: where it stands and the decision (19 Nov 2026)

**State on this base (read from files, not from this README):**

- `tools/scripts/agents-sync.mjs` does **not** exist, and `package.json` has no `agents:sync` or `agents:check` script. The commands above describe a sync that was never brought over.
- `.claude/agents/` is a real directory with five hand-written files (`console-builder`, `mobile-builder`, `platform-reviewer`, `service-builder`, `test-engineer`), not a symlink to `.agents/agents`. `.claude/hooks` is a real directory too. Nothing checks that the two trees agree, so they can drift without CI noticing.
- `flow.config.json` (`preset: neutral`) is present; the `fflow` command is **not installed on the build box**, so what `fflow sync` would do here could not be run or verified tonight.

**Decision (the lead, 19 Nov 2026):** follow Stackra core, whose `.agents` keeps one small file that maps a tier to a model and one that routes work (`models.yaml`, `routing.yaml`; that tree is not on this box, so only the design is followed, not the files). For this product:

1. `.agents/agents/*.md` is the source. A role file declares a `tier:` and **never** a model or an effort.
2. [`models.yaml`](models.yaml) is the one small file that maps each tier to a model and an effort. The **copy step** (`tools/scripts/agents-sync.mjs`, the next piece) reads it and writes the real `model:` and `effort:` into `.claude/agents/<role>.md`.
3. A copied file opens, after its frontmatter, with a provenance line naming its source and the step that wrote it, and is never edited by hand. A file in `.claude/agents` without that line is hand-written: the step never overwrites it.
4. The **drift check** compares each copied file with a fresh copy and names the file that differs. It is registered in the repository check (`pnpm repo:check`), and since only files the step wrote can drift, it has nothing to report until the switch-over.
5. Only the **role** files are copied, and only those with `status: used`. The roster (`roster.yml`) and `ROLES.md` are read by people and by tools, and are not copied. `routing.yaml` (which role takes which kind of work) is not written: the roster and the backlog's take-order do that today.

**Switch-over rule:** no running lane switches to its role file, and nothing in `.claude/agents` is replaced, before the base's first green run. Until then the five hand-written files stay as they are and the role files are the written contract that lanes read.

## Custom fields in a role file's frontmatter

A role file's frontmatter has the fields the tool reads (`name`, `description`, `tools`) and three **custom fields that the tool ignores**. They are for people and for our scripts, not settings of Claude Code:

| Field    | Meaning                                                                                                          |
| -------- | ---------------------------------------------------------------------------------------------------------------- |
| `band`   | where the role sits: lead, deputy, builder, integrator, reviewer, tester, operations, steward                     |
| `tier`   | economy, standard or frontier; turned into a real `model:` and `effort:` by the copy step through `models.yaml`   |
| `status` | used, proposed (written, no seat yet, not copied) or unused                                                      |

The copy step drops all three from the file it writes.

## Roster, roles and procedures

- [`roster.yml`](roster.yml): who runs (every lane and session), as data.
- [`ROLES.md`](ROLES.md): the role files in use, the old roles and what replaces them.
- `agents/<role>.md`: one role, two layers (company, then Academorix) between marker comments.
- Procedures (`rules/`, loaded by a role when it needs them, not always on): `cutting-a-piece`, `checks-before-a-train`, `carry-over-of-an-approval`, `reading-a-failed-run`, `what-a-report-states`.

## Writing a rule

Keep it short and **true**. A wrong always-on rule is worse than no rule — it is loaded into every
session and costs tokens to mislead. Verify every claim against a real file before writing it, and
prefer a rule short enough to stay true as the repo changes.
