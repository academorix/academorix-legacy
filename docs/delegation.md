# Delegation (law)

> **Update 2026-10-15:** all work runs on Claude models only; nothing is routed to GLM or Bedrock stewards any more. The rules below are kept for the review and routing discipline, not for GLM.

Decision: [ADR-0001](adr/0001-delegation-to-opencode.md). This page is the law every session on this
repository follows when work is handed to a model other than Claude.

1. **Claude decides and reviews; opencode executes only.** ADRs, specs, new services or packages, any
   dependency, anything under `docs/**` or `tools/**`, and the review of delegated output are Claude's.
   Single spec tasks whose design names every file, audits, codemods and steward passes are opencode's
   (`amazon-bedrock/zai.glm-5`).
2. **No brief, no run.** A delegated task is a file under `.agents/briefs/` (or `docs/briefs/`) written from
   `TEMPLATE.md` with every section filled. A brief that leaves a decision open goes back to the spec. Paths
   are absolute. Commands are listed one per line and run one at a time. GLM drifts when a brief is
   open-ended and is reliable when the brief names every file.
3. **Named agents.** Runs go through `node tools/scripts/delegate.mjs --agent <name> --brief <file>`; the
   agent is one of `.opencode/agents/*.md`, generated from `.claude/agents/*.md` by
   `tools/scripts/agents-sync.mjs` (`pnpm agents:sync`, `--check` fails on drift). The Claude file is the
   source; a hand edit under `.opencode/agents` is drift.
4. **Delegated runs never write git.** No `add`, `rm`, `mv`, `stash`, `checkout`, `restore`, `reset`,
   `commit`, `push`, `rebase`, `merge`. Files move with plain `mv`. The dispatching session stages explicit
   paths and commits, citing the brief in the body.
5. **Caps.** Two opencode runs and one Claude agent at a time on this machine, shared with every other
   session; the launcher refuses to start above a one-minute load average of 10. `--standalone` always.
6. **Review before commit.** The dispatcher reads the report, runs the gates itself (`pnpm verify`), and
   checks the diff against the brief's "may touch" and "must not touch" lists. Out-of-brief files are
   removed, not kept.
7. **Scoped credentials.** `tools/scripts/delegate.mjs` runs opencode with `AWS_PROFILE=bedrock` (override with
   `AWS_PROFILE`): the IAM user `academorix-bedrock-dev`, allowed `bedrock:InvokeModel*` / `Converse*` and nothing
   else. Never the account root.
8. **No secrets, ever.** Delegated runs never read `.env*` or `.secrets*`, never run `infisical` or
   `encore secret`, and never write a credential-looking value; test values are
   `sentinel-<topic>-<hex>-never-printed`.
