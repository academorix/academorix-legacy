# Bots — agent identities on GitHub, Slack and Linear

Agents' commits, pull requests, comments and posts show as **Academorix Bot**, **Figentra Bot**,
**Retail OS Bot** and **Legal OS Bot**, not as the owner. Files: `tools/bots/`.

| Where | What | Identity per product |
| --- | --- | --- |
| GitHub (org `figentra`) | one GitHub App per product: `academorix-bot`, `figentra-bot`, `retail-os-bot`, `legal-os-bot` | the app itself (`<slug>[bot]`) |
| Slack | one app, **Figentra Bot** | `username` + `icon_url` per message |
| Linear | one OAuth app, **Figentra Bot**, installed with `actor=app` | `createAsUser` + `displayIconUrl` |

## Secrets (Infisical `/agents`, set by a human only)

| Name | Set by |
| --- | --- |
| `FIGBOT_<PRODUCT>_GH_APP_ID` | `register.sh github` |
| `FIGBOT_<PRODUCT>_GH_PRIVATE_KEY` | `register.sh github` |
| `FIGBOT_<PRODUCT>_GH_INSTALLATION_ID` | `register.sh github` (or `github-install`) |
| `FIGBOT_SLACK_BOT_TOKEN` | you, in the Infisical UI |
| `FIGBOT_LINEAR_TOKEN` | `register.sh linear` |

`<PRODUCT>` is `ACADEMORIX`, `FIGENTRA`, `RETAIL_OS` or `LEGAL_OS`. `figbot status` lists which exist
(names only). Agents never read these values; `figbot` reads them at run time and keeps them in its own
process environment.

## Owner setup (once)

**GitHub**

1. In the repo: `packages/academorix/cli/src/core/scripts/bots/register.sh github`. Keep the terminal open.
2. Open <http://localhost:8787/> and click **Create Academorix Bot**. On GitHub, confirm **Create GitHub App**.
3. The terminal prints `stored FIGBOT_ACADEMORIX_GH_APP_ID`, `…_GH_PRIVATE_KEY` and an install link. Open it →
   **Only select repositories** → pick the product's repos → **Install**. The terminal prints
   `stored …_GH_INSTALLATION_ID`.
4. Repeat steps 2–3 for Figentra, Retail OS and Legal OS. The listener exits after the last one.

   | App | Repos |
   | --- | --- |
   | `academorix-bot` | `academorix` |
   | `figentra-bot` | `figentra`, `os` (add `.github`, `enterprise-ci-cd`, `npm-registry` only if agents work there) |
   | `retail-os-bot` | `retail-os` |
   | `legal-os-bot` | `legal-os` |

   Installed later or the wait timed out? `packages/academorix/cli/src/core/scripts/bots/register.sh github-install <product>`.

**Slack**

1. <https://api.slack.com/apps> → **Create New App** → **From an app manifest** → the workspace → paste
   `packages/academorix/cli/src/config/bots/slack-app-manifest.yaml` → **Create**.
2. **Install to Workspace** → **Allow**.
3. **OAuth & Permissions** → copy the **Bot User OAuth Token** (`xoxb-…`) → Infisical → `/agents` →
   add secret `FIGBOT_SLACK_BOT_TOKEN`. Don't paste it anywhere else.

**Linear**

1. Linear → Settings → API → OAuth applications → **New**; fill the fields from `packages/academorix/cli/src/core/scripts/bots/linear-app.md`.
2. `packages/academorix/cli/src/core/scripts/bots/register.sh linear`; enter the client ID and secret when asked (the secret isn't stored).
3. Open the printed URL → **Authorize**. The terminal prints `stored FIGBOT_LINEAR_TOKEN`.

Check: `packages/academorix/cli/src/core/scripts/bots/figbot status` shows every name as `set`.

## How agents use figbot

`packages/academorix/cli/src/core/scripts/bots/figbot` (the owner can also copy it to `~/.local/bin/figbot`). Run it from inside an
academorix checkout or worktree (it finds `.infisical.json` in the main checkout), or set `FIGBOT_ROOT`.

```sh
figbot academorix gh pr create --draft --title "…" --body "…"
figbot academorix git commit -m "fix: …"     # author + committer = academorix-bot[bot]
figbot academorix git push -u origin my-branch   # HTTPS with the app token, never your SSH key
figbot figentra slack '#eng' "Deploy finished"
figbot academorix linear comment ACA-123 "Fixed in #190"
figbot academorix linear issue ACA "Title" "Body in markdown"
figbot status
```

- `gh`: mints a one-hour installation token (JWT signed by `openssl`) and runs `gh` with `GH_TOKEN`.
- `git`: sets `GIT_AUTHOR_*`/`GIT_COMMITTER_*` to `<slug>[bot] <id+<slug>[bot]@users.noreply.github.com>`
  (id cached in `~/.cache/figbot`), turns off credential helpers and commit signing, rewrites SSH remotes to
  HTTPS, and answers git's password prompt through `GIT_ASKPASS` from its own environment. The token is
  never in argv or a remote URL.
- A missing secret fails with `FIGBOT_… not set in Infisical /agents … — see apps/academorix/docs/src/internal/runbooks/bots.md`.
- figbot never prints a token. Don't wrap it in anything that dumps the environment (`env`, `set -x`).

## Linear bridge (the eight agent apps)

`tools/bots/linear-bridge/` connects the eight Linear agent apps (Rawan · Lead, Rasim · Console, Kai · Mobile,
Salma · Services, Maya · Tests, Hadi · Review, Tala · Design, Amin · Check) to the box's lanes. It is separate
from `figbot`: figbot speaks as the product bots with one long-lived token; the bridge speaks as an agent app
with its own short-lived token. Plain Node, no dependency.

**Secrets.** Per bot, `LINEAR_BOT_<NAME>_CLIENT_ID` and `LINEAR_BOT_<NAME>_SECRET` (Infisical `/ci`). The bridge
reads them from `process.env` only, so run it under the run-injection wrapper, which puts them in the
process environment and nowhere else:

```sh
box-secrets -- pnpm academorix bots linear-bridge poll                    # every bot a lane works
box-secrets -- pnpm academorix bots linear-bridge poll --bot salma --dry  # print only, call nothing
box-secrets -- pnpm academorix bots linear-bridge progress salma ACA-123 "Tests written, branch pushed."
box-secrets -- pnpm academorix bots linear-bridge state salma ACA-123 "In Review"
box-secrets -- pnpm academorix bots linear-bridge link salma ACA-123 https://github.com/<org>/<repo>/pull/12 "PR title"
```

- **Token.** `grant_type=client_credentials` against `https://api.linear.app/oauth/token`, scopes `read`,
  `write`, `issues:create`, `comments:create` (`app:assignable` and `app:mentionable` are install-time
  properties of the apps, already set by the owner). One token per bot, held in memory with its expiry,
  renewed a minute early and once after a 401; never written anywhere.
- **Poll.** Lists the issues delegated (or assigned) to the app that are not Done or Canceled, and hands each
  new one to a lane of the bot's role (`/work/handover/linear/LANE-ROLES.md`) with
  `lane nudge <lane> "<ACA-id>: <title> <url>"`. The lane is the first idle lane of the role per `lane list`
  ("idle" = state `idle`, or `running` under 90% of its 5-hour window), else the first lane of the role. One row
  per lane per poll, the rest wait for the next poll; urgent first. Oversight-project issues go to the
  `oversight` lane only. Rawan and Tala have no lane, so they are not polled. The titles are Linear data, cut to
  one short line; a title holding an email, a phone number or a token is replaced by "(title withheld)".
- **Seen list.** `/work/state/linear-bridge/seen.json` (override `LINEAR_BRIDGE_STATE_DIR`): issue ids,
  identifiers and timestamps, per bot, forgotten after 120 days. A hand-over that failed is not recorded and is
  retried at the next poll. Run one poller at a time (cron, not parallel).
- **Progress and link.** `progress` posts an agent activity (type `thought`) when the issue has an open agent
  session, else a comment, as that bot. `link` adds an attachment with the PR URL (https only, no credentials
  or token-like query).
- **Dry.** `--dry`, or any targeted bot's pair missing from the environment: it prints what it would do and
  calls nothing (no token, no Linear, no lane, no seen file).

**What it never does.**

- It never moves an issue to Done, Completed or Canceled: `state` refuses those names and any state of a
  `completed` or `canceled` type. Done follows the train landing, set by a human or the lead.
- It never prints, logs or stores a token, a secret or a client id: every output line is redacted, errors carry
  an HTTP status and Linear's short code only, `seen.json` has no text, and the `lane` child process does not
  inherit the `LINEAR_BOT_*` variables.
- It never sends text containing an email address, a phone number or a token-like string (exit 3).
- It never starts CI, touches GitHub or reads a vault itself; tests use a fake fetch, fake env and a fake
  dispatcher (`pnpm academorix test bots`).

## Rule: bots never get Actions

The apps have contents, pull requests, issues (write), metadata and checks (read) — nothing else. No
`actions`, no `workflows`, no webhook. A bot that can edit `.github/workflows` or trigger runs could reach
CI secrets; a change to that rule is an owner decision, not a manifest edit. `packages/academorix/cli/__tests__/bots/figbot.test.mjs`
fails if a manifest's permissions change. If GitHub ever asks to approve new permissions for a bot app,
decline unless you changed them yourself.

## Add a product bot

1. Copy `tools/bots/github-app-<existing>.json` to `github-app-<product>.json`; change `name`, `url`,
   `description` (name must give the slug `<product>-bot`).
2. Add the product to `icons.json`, the `PRODUCTS` list and `product_info` in `figbot`, `PRODUCTS` in
   `register.mjs`, the `products` array in `create-github-apps.html`, and the test's `PRODUCTS`.
3. `node --test packages/academorix/cli/__tests__/bots/figbot.test.mjs`, then the owner runs `register.sh github <product>`.
   Slack and Linear need nothing: they reuse Figentra Bot with the new name and icon.

## Rotate keys

- **GitHub private key:** github.com/organizations/figentra/settings/apps/`<slug>` → **Private keys** →
  **Generate a private key** (downloads a `.pem`). Infisical `/agents` → replace
  `FIGBOT_<PRODUCT>_GH_PRIVATE_KEY` with the file's contents → delete the old key on GitHub → shred the
  download (`rm -P` or empty the Trash). Installation tokens expire within an hour on their own.
- **Slack:** app → **OAuth & Permissions** → **Revoke tokens**, reinstall, put the new `xoxb-…` in
  `FIGBOT_SLACK_BOT_TOKEN`.
- **Linear:** Settings → API → the app → revoke its authorization (or **Rotate secret**), then
  `register.sh linear` again. If Linear reports an expiry when you register, rerun it before then; figbot
  says so on a 401.
- **Suspected leak:** suspend the GitHub App installation first (org → Settings → GitHub Apps → Configure →
  **Suspend**), then rotate.
