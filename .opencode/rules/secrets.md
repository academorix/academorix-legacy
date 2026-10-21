# Secrets — names only, humans set values

Source: owner rule `~/.claude/rules/secrets.md` (Basalt ADR-0085), AGENTS.md rule 8,
docs/HANDOVER.md §6, memory `feedback-never-run-owner-secret-scripts`. Those win if this copy drifts.

Two kinds, two mechanisms. Never a third.

| Kind | Where the value lives | Who sets it | How code reads it |
| --- | --- | --- | --- |
| Application secret (Stripe, OAuth client secrets, webhook signing keys, provider API keys) | Encore secret manager, per environment | a human (`encore secret set --type <env> NAME`) | `secret("NAME")` from `encore.dev/config`, read through `readAppSecret()` in `services/lib/secrets.ts` |
| Cloudflare Worker secret | the Worker's secret bindings | a human | binding |
| Developer / MCP token (HeroUI, Context7, Buffer, GitLab …) | Infisical `/agents` (EU, env `dev`) — nowhere else, no `.env` fallback | a human, in Infisical | `tools/scripts/mcp.sh` injects it into the MCP process; agents never read it |

## You may
- Declare `secret("Name")` in a service and **name the key and its purpose in your report**.
- List names: `node tools/scripts/secrets-doctor.mjs` if present, or `git grep 'secret("' origin/main -- services`.
- Reference a token in MCP config as a bare `$VAR` (not `${VAR}`) behind `./tools/scripts/mcp.sh`.
- Use test sentinels `sentinel-<topic>-<hex>-never-printed`. Tests and CI `verify` need zero secrets.

## You must never
- Write a value into a file, test, fixture, log, comment, commit, PR, Slack or chat message.
- Read `.env*`, `services/.secrets.local.cue`, `~/.ci-env`, `~/.sentryclirc`, or run `printenv`.
- Run `encore secret get|set|list`, `infisical export`, `infisical secrets get` — they are behind an `ask`
  permission; answer "no" yourself and hand the line to the owner instead.
- **Run an owner secret script, not even with `sh -x` or `bash -x` to "debug" it.** A trace is an
  execution. On 2026-10-18 a `sh -x` of `sync-secrets.sh` set 22 staging secrets by itself.
  Owner-only scripts: `.agents/bin/sync-secrets.sh`, `ci-box put-env`, `tools/scripts/secrets/*`,
  any `register.sh`, `tools/scripts/seed-env.sh` (needs the SeedKey). Debug them only by reading
  (`cat`, `grep`) or by running a copy where every `encore secret set` / `infisical` / `ssh` call is
  replaced by `echo NAME`.
- Reintroduce `.env` / `.env.example`, Doppler or a second vault.

## When a deploy needs a secret
A new `secret()` must exist in the target Encore environment **before** the deploy, otherwise
provisioning fails with `secret key(s) not defined: <Name>`. Report the missing names to the owner
(#acx-blockers) with the one-line command they run; never set them yourself.
