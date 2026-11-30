# Secrets

Two kinds, two mechanisms. Never a third.

| Kind                                                                                                                           | Where the value lives                                  | Who sets it                                             | How code reads it                                                                 |
| ------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------ | ------------------------------------------------------- | --------------------------------------------------------------------------------- |
| **Application secret** (Stripe keys, OAuth provider client secrets (Google/Apple), webhook signing secrets, provider API keys) | Encore's secret manager, per environment               | a human: `encore secret set --type <dev\|prod\|…> NAME` | `const key = secret("NAME"); … key()` from `encore.dev/config`                    |
| **Developer token** for an MCP server (HeroUI, Context7, GitLab PAT, Stripe _restricted test_ key)                             | root `.env` (gitignored); `.env.example` is its schema | the developer, on their machine                         | `packages/academorix/cli/src/core/scripts/deploy/mcp.sh` sources it for the server process — agents never read it |

- **Adding an application secret** (an agent's job): declare `secret("NAME")` in the service, name the key and its purpose in your report. **Setting, rotating or deleting a value is a human's job.** Never write a value into a file, a test, a fixture, a log, a comment, or a chat message.
- **Adding a developer token**: add the `KEY=` line with a one-line comment to `.env.example`, reference it in `.mcp.json` as bare `$KEY` (not `${KEY}` — Claude Code expands that form itself and disables the server when unset), and say so in your report.
- **Worker secrets** (a Cloudflare Worker's own secrets, never an Encore secret): the Shopify embedded app
  (`packages/integrations/shopify/academorix-app`) reads two, named `SHOPIFY_API_KEY` (the app's client id) and
  `SHOPIFY_API_SECRET` (its client secret; it signs session tokens and webhooks). A human sets both in Infisical
  (`/packages/integrations/shopify`, env `staging` or `prod`) and copies them to the Worker with
  `pnpm academorix secrets sync-shopify-app <staging|prod>`; never `wrangler secret put` by hand with a typed
  value, never a value in `wrangler.jsonc`, a test or a fixture (the app's tests make their own secret per run).
- **Reading a value is not your job either.** `cat .env`, `printenv`, `encore secret get` are denied by `guard-bash.mjs`. `pnpm academorix secrets doctor` prints key names only.
- **Tests and the CI `verify` stage need zero secrets.** `encore test` runs with local infrastructure. A test that needs a real credential is a design finding.
- **CI deploy/release jobs** obtain secrets through the OIDC fragment in `.gitlab/secrets.yml` (`extends: [.vault-oidc]`, `vault_run <env> /ci -- <cmd>`), reading `/ci` only. No token is stored as a GitLab variable.
- **The image never bakes a value.** `encore build docker` produces an image that reads secrets from the runtime environment Encore injects.
- Local overrides for development go in `services/.secrets.local.cue` (gitignored), never in `.env`.
