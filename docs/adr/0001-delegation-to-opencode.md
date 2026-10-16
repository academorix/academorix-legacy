# 0001 — Delegation: bounded work goes to opencode (GLM-5 on Bedrock), design and review stay on Claude

- Status: Superseded (2026-10-15)
- Date: 2026-10-04
- Deciders: the owner
- Refines: `AGENTS.md` (agent guide). Mirrors the figentra-os decision ADR-0023; both repositories work the same way.

> 2026-10-15: Claude models only; OpenCode/GLM delegation removed. The runner, agent twins, briefs and `docs/delegation.md` are gone; Opus coordinates and handles risky work, Sonnet does features, fixes and mechanical edits, Haiku does trivial docs. The text below is kept as history.

## Context

Claude sessions are the scarce resource: usage windows close, the machine runs several sessions, and most of
the work after a spec exists is mechanical. `opencode` (CLI v2) on Amazon Bedrock with `zai.glm-5` ran
steward passes and implementation tasks in figentra-os on 2026-10-04 with results equal to the Haiku
stewards' when the brief was tight. The same model drifted into unspecified packages, reversed recorded
decisions and added catalog entries when it was run from a chat session with an open-ended goal. The
difference was the brief, not the model.

## Decision

1. **What is delegated.** Single spec tasks whose design names every file (one task per run), audits,
   codemods, gap-filling against a checklist and steward passes go to opencode. Design (ADRs, specs),
   review of delegated output, new services or packages, dependencies, `docs/**`, `tools/**`, and
   `pnpm-workspace.yaml` stay on Claude.
2. **The brief is the contract.** A delegated task is a file under `.agents/briefs/<date>-<slug>.md` (or
   `docs/briefs/` when committed) built from `TEMPLATE.md`: Goal (one sentence), Read first (absolute paths),
   Files you may touch, Files you must not touch, Steps, Standards, Verify (exact commands, one at a time),
   Report. A brief that leaves a decision open is not sent; the decision is made in the spec first.
3. **Agents, not prompts.** `.opencode/agents/<name>.md` defines each opencode agent with the same body as
   the matching `.claude/agents/<name>.md`; `tools/scripts/agents-sync.mjs` keeps the two in step (the Claude
   file is the source). `opencode.jsonc` at the root declares the default model and the permissions (git
   writes denied, network denied, sub-agents denied, `.env*` / `.secrets*` / secret commands denied).
4. **One launcher.** `node tools/scripts/delegate.mjs --agent <name> --brief <file>` runs
   `opencode run --standalone --auto --agent <name>` with the brief as the message, logs to
   `.agents/briefs/logs/<slug>.log` with the exit code on the last line, and refuses to start when the
   one-minute load average is above 10 or two delegated runs are already alive. `--standalone` is mandatory:
   the desktop OpenCode app's shared service hangs the CLI.
5. **Review is not optional.** The dispatching Claude session reads the report, runs the gates itself,
   checks the diff against the brief's file lists, stages explicit paths, and commits citing the brief.
   Delegated runs never run git commands that write; a run that did is reverted and its brief fixed.
6. **Concurrency.** At most two opencode runs and one Claude agent at a time on this machine, shared with
   the other sessions and with the figentra-os repository.

## Consequences

- Positive: Claude tokens go to decisions and review; mechanical passes cost Bedrock; the brief file is the
  audit trail and the retry unit.
- Negative / costs: writing a tight brief takes longer than typing a prompt; agents and briefs are more files
  to keep in sync (the sync script's `--check` mode carries that).
- Lesson recorded: GLM drifts when a brief is open-ended and is reliable when the brief names every file.

## Revival trigger

If an Anthropic model becomes available on the Bedrock account, the default model in `opencode.jsonc`
changes; nothing else does.
