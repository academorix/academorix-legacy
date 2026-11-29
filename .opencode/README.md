# OpenCode for Academorix — setup and training guide

This folder lets OpenCode carry on the Academorix work after Claude with the same rules, ADRs, roles
and procedures. It holds **no secret values** — only names and where each one lives.

Owner's ask (2026-10-18): "teach open code all things so it can work after you. All rules, ADRs …
guide him and train him very well on all tasks."

---

## 1. How it is set up

| Piece | Where | What it does |
| --- | --- | --- |
| Config | `.opencode/opencode.jsonc` | `instructions` (always-loaded rules), `default_agent: coordinator`, `permissions` (ask/deny rules), `mcp.servers` |
| Always-loaded rules | `AGENTS.md`, `docs/HANDOVER.md`, `.opencode/rules/*.md` | Loaded into every session. Each rule file names its source; the source wins on drift |
| Agents | `.opencode/agent/*.md` | `coordinator` (primary) + 6 subagents |
| Slash commands | `.opencode/command/*.md` | step-by-step procedures: `/state`, `/implement-row`, `/merge-train`, `/linear-sync`, `/ci-test`, `/deploy-check` |
| Global (machine) | `~/.config/opencode/` | `AGENTS.md` (generic quality rules), agents `implementer` + `scout` (used by `.agents/bin/run-plan.mjs`), skill `heroui-native` |

Schema notes (OpenCode **v2.0.22**, checked against `https://opencode.ai/config.json` and
`opencode debug config` / `opencode debug agents`):

- `permissions` is an ordered list of `{ action, resource, effect }`. **The last matching rule wins.**
  Actions used here: `shell` (the bash tool; resource = the command), `read`, `edit`, `subagent`.
  The v1 `permission: { bash: {...} }` object form still loads but is deprecated.
- Agent markdown frontmatter uses the same `permissions:` list, plus `description`, `mode`
  (`primary` | `subagent` | `all`) and optional `model`.
- OpenCode scans `{agent,agents}/**/*.md` and `{command,commands}/**/*.md`, so the singular folders here work.
- `$VAR` inside an MCP `command` is expanded by `tools/scripts/mcp.sh` (Infisical `/agents`), not by OpenCode.
- `opencode --auto` / `run --auto` **auto-approves every `ask`**. Never use it for coordinator work; the
  owner-only secret scripts are `deny`, which `--auto` does not override.

### Models
No model is pinned. Each agent file carries a commented suggestion; the owner picks. Suggested ranking
for non-Anthropic, non-OpenAI models on Bedrock (check `opencode models amazon-bedrock` for the exact
ids your region serves; the `global.` profiles route across regions, confirm EU data residency first):

| Rank | Model | Id seen on this machine | Use for |
| --- | --- | --- | --- |
| 1 | Kimi K3 | `amazon-bedrock/global.moonshotai.kimi-k3` | coordinator, merge-train, platform-reviewer |
| 2 | GLM-5.3 | `amazon-bedrock/global.zai.glm-5.3` | builders |
| 3 | MiniMax M2.5 | `amazon-bedrock/minimax.minimax-m2.5` | docs, summaries, mechanical edits |
| 4 | Grok 4.7 | `amazon-bedrock/global.xai.grok-4.7` | second opinion / fallback |
| 5 | Devstral 2 | `amazon-bedrock/mistral.devstral-2-123b` | small mechanical code changes |

Route by risk (memory `feedback-delegation-rule`): tenancy, security, money, medical and merge
decisions go to the strongest model; docs to the cheapest.

### MCP servers
| Server | Kind | Auth | Used for |
| --- | --- | --- | --- |
| `encore-cloud` | remote | OAuth (`opencode mcp auth encore-cloud`) | rollouts, builds, traces, `secret_list` (names), DB queries on deployed envs |
| `encore-local` | local, **disabled** | none | the local `encore run` app; enable when you run it |
| `linear` | remote | OAuth | team ACA issues and projects |
| `cloudflare-api` | remote | OAuth | Workers, routes, DNS |
| `expo` | remote | OAuth | EAS build list/logs (read), docs |
| `slack` | remote, **disabled** | needs a Slack app approved by the workspace admin | #claude-coord, #acx-blockers. Until enabled, give the owner the message text to post |
| `context7` | local via `mcp.sh` | `$CONTEXT7_API_KEY` from Infisical | version-accurate library docs |
| `heroui-pro`, `heroui-native-pro` | local via `mcp.sh` | `$HEROUI_PERSONAL_TOKEN` from Infisical | component docs (look up before using) |
| `uniwind` | remote | none | Uniwind docs |
| `buffer`, `google-ads`, `google-analytics`, `elevenlabs`, `meta-ads` | marketing | see comments | the marketing session's tools; Buffer schedules only |

`opencode mcp list` shows status; `opencode mcp auth <name>` signs a remote server in.

---

## 2. Which agent for what

| Agent | Mode | Use it for | Never |
| --- | --- | --- | --- |
| `coordinator` | primary (default) | planning batches, briefing up to 5 builders at a time, trains, tests on ci-box, Linear, HANDOVER upkeep | owner-only steps (secrets, deploys, paid builds) |
| `service-builder` | subagent | one Encore service change + its tests, from a brief | git writes, `encore test` on the Mac, secrets |
| `console-builder` | subagent | `apps/console` screens and platform primitives | new deps, hex colours, git writes |
| `mobile-builder` | subagent | `apps/mobile` screens | EAS builds, native modules, git writes |
| `test-engineer` | subagent | e2e, service and isolation tests | product fixes, tests on the Mac |
| `platform-reviewer` | subagent, read-only | PASS/BLOCK review of a UI diff against `docs/standards/ui.md` + spec 051 | edits |
| `merge-train` | subagent | the HANDOVER §7 recipe for a list of PRs | `mkt/*`, `backup/*`, `parked/*`, force-push |

Builders are ports of `.claude/agents/*.md` — when one side changes, change the other.
Call a subagent from the coordinator with `@service-builder <brief>` (or the task tool).

---

## 3. The first 10 things to read

1. `docs/HANDOVER.md` — the state, work in flight, what's left, every procedure.
2. `AGENTS.md` — rules 1–11 and the PII table.
3. `REMAINING-TASKS.md` — section headers, then the section you work in.
4. `.opencode/rules/secrets.md` — then never break it.
5. `.opencode/rules/coordination.md` — batch overview, agent budget, Slack, Linear.
6. `.opencode/rules/testing-and-ci.md` — heavy.sh, ci-box, never tests on the Mac.
7. `.opencode/rules/deploys.md` — owner-run deploys and the EAS cost trap.
8. `docs/standards/ui.md` — before any screen, email or PDF.
9. `docs/adr/README.md` — the decisions; read an ADR before touching its area.
10. `docs/runbooks/owner-decisions-2026-10-18.md` — what the owner already decided (don't re-ask).

---

## 4. Worked examples

Start OpenCode in the repo (`opencode` from `/Users/akouta/Projects/academorix`); the coordinator is
the default agent.

### `/state`
```
/state
```
Gathers `origin/main`, open PRs, `ci-box status`, the resource log and the Mac lock, then reads
HANDOVER §1–§4, `/health` on both APIs, Encore rollouts, the last EAS builds and Linear counts.
Output: one table per area plus "Owner items" and "Recommended next batch". Changes nothing.

### `/implement-row <id>`
```
/implement-row 2.36
```
Finds row 2.36, its Linear issue and any existing draft PR; posts the overview; creates
`.claude/worktrees/bl-2.36` from fresh `origin/main` with the BASE_OK check; briefs `@service-builder`
(then `@console-builder` if the row has UI); reviews the diff (`@platform-reviewer` for UI);
typecheck/lint via heavy.sh; commits explicit paths; `git push --no-verify` (you are asked);
opens a **draft** PR; moves the Linear issue forward.

### `/merge-train <prs>`
```
/merge-train bl/settings-*
/merge-train 600-612 615
```
Resolves the PR list (skips `mkt/*`, `backup/*`, `parked/*`), posts the overview, hands it to
`@merge-train`: `integration/landing-N` from origin/main, merges in PR order, renumbers colliding
migrations/ADRs, unions i18n (en/ar/ru), regenerates (`pnpm settings:gen`, client, inventories,
query-key baseline), typecheck/lint, opens the landing PR. You then run `/ci-test`, merge with
`gh pr merge --admin --merge` (asks), open the tasks PR, post in #claude-coord, `/linear-sync`.

### `/linear-sync`
```
/linear-sync after train 3
```
Dry-runs `/Users/akouta/Projects/academorix/.agents/bin/linear-sync.mjs`, then `--apply`; falls back to
the `linear` MCP. Never moves an issue backwards; labels vanished rows `needs-check`.

### `/ci-test <suite>`
```
/ci-test backend:commerce .claude/worktrees/landing-4
/ci-test console-e2e:console/shell.spec.ts
```
Announces in #claude-coord, runs `ci-box run "<session> <suite>" <dir> "<command>"` on a free EC2 box,
reports pass/fail/flaky with the first failures classified (bug / drift / environment).

### `/deploy-check`
```
/deploy-check
/deploy-check staging
```
Read-only: `/health`, Encore `rollout_list`/`rollout_get`, secret-name drift vs `origin/main`,
Cloudflare Worker versions and routes, last EAS builds and any EAS workflow with a push/PR trigger.
Ends with the owner's exact next command where one is needed.

---

## 5. Common failure modes and their fixes

| Symptom | Cause | Fix |
| --- | --- | --- |
| A stray `app.json` / `eas.json` at the repo root; EAS says "no project" or builds the wrong thing | EAS was run from the repo root | Delete the root strays (don't commit them). Run EAS **only from `apps/mobile`** — and only the owner, it costs money |
| EAS or Encore build fails in the HeroUI Pro installer (`tools/scripts/heroui-pro-install.mjs`) | `HEROUI_AUTH_TOKEN` (and `UNIWIND_AUTH_TOKEN` on EAS) missing in that environment | Owner item: set the EAS secret / Encore build env / box `~/.ci-env` (`ci-box put-env`, owner-run). Not a code fix |
| Encore deploy fails: `secret key(s) not defined: <Name>` | A new `secret()` was merged but not created in that env | `/deploy-check` lists missing names; the owner sets them (empty is allowed to switch a feature off), then redeploys the same commit |
| Encore rollout `deploy_failed` / "not yet serving traffic" but `/health` is 200 | Slow App Run switchover | Check `/health` and traces; redeploy without rebuilding only if it's really down |
| `ci-box run` hangs or the box is "stopped" | Box idle-stopped after 60 min | Normal; `ci-box run` starts it (1–2 min). `ci-box status` to see; another session may hold the lock |
| A subagent refuses: "no owner authorization" | The brief paraphrased or omitted the owner's words | Quote the owner verbatim with date and source (HANDOVER, owner-decisions runbook). Never invent authority |
| A loop of paid EAS builds | An EAS workflow on `push` / `pull_request`, or retries | EAS workflows are manual only (#624). Check `apps/mobile/.eas/workflows/*.yml` on old branches; never retry a build in a loop; ask first |
| Mac crawls / OOM | Too many agents or tsc in parallel | ≤ 5 builders per session; heavy.sh for typecheck/lint; tests on ci-box; watch `/tmp/figentra-resources.log` |
| An agent branch is ~200 commits behind; merging it would drop work | Worktree started from an old base | Always `git worktree add … origin/main` after `git fetch` and require BASE_OK |
| `pnpm install` in a worktree breaks HeroUI imports | install reset the licensed-package symlinks | Re-run the link step of `.agents/bin/worktree-deps.sh`; offline: `--ignore-scripts` |
| Pre-push hook fails on unrelated flaky tests | hooks run the full suite on a busy Mac | Run your checks via heavy.sh / ci-box, then `git push --no-verify` and say so in the PR |
| Temptation to "debug" `sync-secrets.sh` with `sh -x` | — | **Never.** A trace executes it and moves real secrets. Read it with `cat`/`grep`, or run a copy with the writes replaced by `echo NAME` |

---

## 6. Hard lines (from the owner — not negotiable)

- No secret values anywhere; never run owner secret scripts; `secret("Name")` + report the name.
- No `encore test`, e2e or `act` on the Mac.
- No prod deploy, paid build, money movement or legal sign-off without the owner.
- Never stage `.agents/`, `.mcp.json`, `services/encore.app`, `services/.secrets.local.cue`,
  `apps/landing/next-env.d.ts`, `apps/mobile/uniwind-types.d.ts`. Never touch `mkt/*`, `backup/*`, `parked/*`.
- Batch overview before every batch; up to 5 builders per session.
- Keep `docs/HANDOVER.md` true.
