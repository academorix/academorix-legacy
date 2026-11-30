# `.agents/rules/` — neutral rule frontmatter

Every file here is prose an agent should follow, plus a small **neutral, assistant-agnostic**
frontmatter block that `tools/scripts/agents-sync.mjs` reads and translates into each
assistant's own dialect when it projects this file into `.claude/rules/`, `.kiro/steering/`,
and `.cursor/rules/`.

This is deliberately **not** any one assistant's vocabulary (not Kiro's `inclusion`, not
Cursor's `alwaysApply`) — those differ enough between assistants (see the table below) that
writing one of them here would force a lossy or wrong translation for the other two. Author
against the neutral schema; let the sync script do the translation.

## Schema

```yaml
---
title: <string> # required. Short display name.
description:
  <string> # required, one line. Used verbatim as Kiro's `description`
  # and Cursor's `description` — both use it to judge
  # relevance when the rule isn't attached by an exact path.
always:
  true|false # optional, default false. true = load unconditionally,
  # every session, regardless of which file is open.
applies_to:
  [<glob>, ...] # optional, default []. Root-relative globs (minimatch,
  # {dot:true} semantics). The rule is relevant when the file
  # being touched matches one of these.
manual:
  true|false # optional, default false. true = never auto-attached; only
  # pulled in when a human/agent explicitly asks for this
  # rule by name.
---
```

Precedence when more than one of `always` / `applies_to` / `manual` is meaningfully set:
`manual` beats `always` beats `applies_to`. If none is set (all absent/false/empty), the
rule defaults to `always` — this mirrors a verified Kiro behavior ("absent/invalid
`inclusion` is treated as `always`") applied uniformly so a rule authored without a mode
never silently loads nowhere.

### Globs are root-relative minimatch, `{dot:true}` — same rules Kiro's `fileMatchPattern` uses

- `apps/**` matches anything under the repo-root `apps/` directory, at any depth.
- `**/package.json` matches a `package.json` at **any** depth — plain `package.json` would
  only match one sitting at the repo root.
- A pattern with no leading `**/` is anchored to the repo root. `brand/**` would **not**
  match a nested `apps/academorix/landing/brand/` — you'd need `**/brand/**` for that.
- Write `applies_to` as a YAML/JSON-style array (`["a", "b"]` or a `-` list), never a
  `|`-separated string — a `|`-joined string is one literal pattern, not alternation, and
  will never match anything.

## Per-assistant translation

| neutral               | Kiro (`inclusion`)                                                | Cursor (`.mdc`)                                                                                                                                        | Claude Code / Cline                                                                                                                                        |
| --------------------- | ----------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `always: true`        | `inclusion: always`                                               | `alwaysApply: true`                                                                                                                                    | no frontmatter emitted — the file is just always in `rules/`, read at the agent's own discretion (neither assistant has a file-scoped auto-load mechanism) |
| `applies_to: [globs]` | `inclusion: fileMatch` + `fileMatchPattern: [globs]` (YAML array) | `alwaysApply: false` + `globs: [globs]`                                                                                                                | — (same as above)                                                                                                                                          |
| `manual: true`        | `inclusion: manual`                                               | `alwaysApply: false`, no `globs` (closest equivalent: Cursor's "Agent Requested" — attached via `description` at the agent's judgement, never by path) | — (same as above)                                                                                                                                          |
| `title`               | `name`                                                            | — (not used)                                                                                                                                           | folded into the body's own `# Heading`, not emitted as frontmatter                                                                                         |
| `description`         | `description`                                                     | `description`                                                                                                                                          | — (not used)                                                                                                                                               |

Claude Code and Cline need no frontmatter at all, so their generated files carry only the
provenance comment and the rule body — the neutral `always`/`applies_to`/`manual` split has
no mechanical effect for them today.

## Generated files, never hand-edited

`.claude/rules/*.md`, `.kiro/steering/*.md`, and `.cursor/rules/*.mdc` are **generated**,
not symlinked (unlike skills/agents/hooks/templates/specs, which are identical bytes
everywhere and stay symlinks). Every generated file opens with (after its frontmatter, if
any):

```
<!-- generated from .agents/rules/<name>.md by tools/scripts/agents-sync.mjs — edit the source, not this file -->
```

Edit the source file here, then run `pnpm academorix agents sync`. `pnpm academorix agents check` (part of
`pnpm verify`) fails the build if a generated file is missing, hand-edited, or stale, or if
a real hand-authored file sits at a path a generated file would occupy (reported as a
conflict, never overwritten — see `tools/scripts/agents-sync.mjs`'s own header comment for
the full algorithm).

## Adding a new rule

1. Write `.agents/rules/<name>.md` with the neutral frontmatter above, then the prose body.
2. Decide `always` vs `applies_to` vs `manual` honestly for **this repo** — don't default to
   `always` out of convenience; a rule that only matters when touching `package.json` should
   say so, so Kiro and Cursor don't load it into every unrelated conversation.
3. Run `pnpm academorix agents sync` and confirm the generated files under `.claude/rules/`,
   `.kiro/steering/`, and `.cursor/rules/` look right.
