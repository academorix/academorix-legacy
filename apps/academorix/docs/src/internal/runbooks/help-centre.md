# Help Centre runbook (help.academorix.com)

The public Help Centre is `apps/academorix/docs` (Fumadocs + MDX on Next.js, served by a Cloudflare Worker
through OpenNext, like the landing). Production is **help.academorix.com**, staging
**staging.help.academorix.com**. App details: `apps/academorix/docs/README.md`.

Agents build, test and open PRs; deploys run from CI (`.github/workflows/frontends.yml` →
`packages/academorix/cli/src/core/scripts/deploy/deploy-frontends.sh <env> docs`). Production runs only behind the `production`
GitHub Environment approval. Nothing below needs a secret value from an agent.

## What the Help Centre needs in Cloudflare

The Worker, its two Custom Domains, and the two bindings of the "Was this page helpful?" store
(ACA-2690; the "Was this section helpful? / Report an issue" row under a reference section uses the
same store): a Workers Analytics Engine dataset (`HELP_FEEDBACK`; Cloudflare creates it on the first
write and keeps each data point three months) and a Workers Rate Limiting counter
(`HELP_FEEDBACK_LIMITER`, namespaces 3001-3004). Both are declared per environment in
`apps/academorix/docs/wrangler.jsonc`, so a deploy makes them; nobody creates anything by hand. No KV
namespace, no D1 database, no R2 bucket: every page is prerendered at build and served from the
Worker's own static assets (`apps/academorix/docs/open-next.config.ts`). The Worker's one variable,
`ACADEMORIX_APP_ENV`, is in `apps/academorix/docs/wrangler.jsonc` per environment.

The Worker has one secret, `HELP_FEEDBACK_KEY`: the HMAC key the store's rate limiter uses to turn
a network (an IPv4 address or an IPv6 /64) and the day into its counter key, so every isolate makes
the same key for one network and the edge counter counts per network, while nobody without the key
can work an address back from it. The key is never stored with an answer and never logged. Only the
owner sets it (owner step 2a below); until it is set the store still answers, with a random key per
isolate (the edge then counts per isolate, so the effective limit is looser).

Invocation logs and traces are off in every environment (`observability` in
`apps/academorix/docs/wrangler.jsonc`, held by `apps/academorix/docs/scripts/check-worker-entry.mjs`): an invocation log
would keep each request's address, user agent and location. Do not turn them on, even to debug: use
a short live tail instead, and say so in the incident notes.

### Reading the feedback

Support reads the answers with the Analytics Engine SQL API (an account token with "Account
Analytics: Read", held by the owner; never in this repo). One row per answer: `index1` the product,
`blob1` the page path, `blob2` the language, `blob3` `yes` / `no`, `blob4` the note (e-mail
addresses, links and numbers already taken out), `blob5` the section id for an answer under a
reference section ("Report an issue" is a no with a note; empty for the whole page), `double1` 1 for
yes. For example:

```sql
SELECT blob1 AS page, sum(double1) AS yes, count() - sum(double1) AS no
FROM academorix_help_feedback
WHERE timestamp > now() - INTERVAL '30' DAY
GROUP BY page ORDER BY no DESC
```

Treat a note as possibly personal (a reader can still type a name): read it in place, never copy it
into a ticket, a chat or a sheet.

| Environment | Worker | Custom Domain |
| --- | --- | --- |
| staging | `academorix-docs-staging` | `staging.help.academorix.com` |
| production | `academorix-docs` | `help.academorix.com` and `docs.academorix.com` (a 301 to `help.`) |

`docs.academorix.com` has no site of its own until a public API reference exists (ADR 0014 gives
that name to the reference). The Worker answers it with a 301 to the same path on `help.`
(`apps/academorix/docs/src/functions/edge.function.mjs` `docsRedirect`), cached for an hour. Every other reserved name on the
domain (`hub`, `developers`, `developer`, `downloads`, `status` …) that has no Custom Domain of its
own answers a plain "Nothing here" page from the console Worker (`apps/academorix/console/src/worker/hosts.ts`
`reservedHost`, `RESERVED_LABELS`), never the sign-in.

## Owner steps (once)

1. **DNS check, Cloudflare → academorix.com → DNS → Records.** Make sure there is **no** record
   named `help`, `docs` or `staging.help`. A Worker Custom Domain creates its own record and fails when one
   exists. The wildcard `*` record for workspace hosts does not get in the way: an explicit Custom
   Domain wins over the console's `*.academorix.com/*` route (`apps/academorix/docs/src/internal/runbooks/domains.md` §1), and
   `help` is a reserved academy slug (`packages/academorix/domain/src/core/platform/signup.ts`).
2. **CI token.** The `CLOUDFLARE_API_TOKEN` in the GitHub Environments `staging` and `production`
   is the one that already deploys the landing and the ops console (it created
   `staging.ops.academorix.com`). It needs *Workers Scripts: Edit* on the account and *Workers
   Routes / DNS: Edit* on the `academorix.com` zone; nothing to change if those deploys work.
2a. **The limiter key, once per environment (owner only).** A random value of at least 32
   characters from the owner's secret store, never reused between environments, never in this repo
   or a chat. Cloudflare → **Workers & Pages** → the Worker (`academorix-docs-staging`, then
   `academorix-docs-staging-aws`, `academorix-docs-dev` and, for production, `academorix-docs`) →
   **Settings** → **Variables and Secrets** → **Add** → type **Secret**, name
   `HELP_FEEDBACK_KEY`. Changing it later is safe: it only restarts the day's counts.
3. **Staging.** After the PR reaches `main`, the push runs `frontends.yml` (target `all`), or run it
   by hand: GitHub → Actions → **frontends** → **Run workflow** → env `staging`, target `docs`. The
   first deploy creates the Worker `academorix-docs-staging`, the Custom Domain
   `staging.help.academorix.com`, its DNS record and its certificate (Cloudflare issues the
   two-level certificate itself, as for `staging.ops.academorix.com`; allow a few minutes).
   - If the Custom Domain is not created (token scope), add it by hand: Cloudflare → **Workers &
     Pages** → `academorix-docs-staging` → **Settings** → **Domains & Routes** → **Add** →
     **Custom domain** → `staging.help.academorix.com` → **Add domain**.
   - Check: `https://staging.help.academorix.com` opens, `/ar` is right to left, ⌘K search finds
     "invoice", and every answer carries `X-Robots-Tag: noindex, nofollow`.
4. **Before production: the privacy wording.** The Help Centre's *Where your data is stored* says
   data is stored in the UAE (owner rule, 2026-11-12), and the landing's privacy policy and DPA
   (`apps/academorix/landing/src/constants/marketing/content/docs/legal.constant.ts`, `REGION`) now name the UAE too. Check they
   still agree before step 5, and hold the Help Centre's production deploy if they do not.
5. **Production.** GitHub → Actions → **frontends** → **Run workflow** → branch `main`, env `prod`,
   target `docs` → approve the `production` environment. This creates `academorix-docs` and the
   Custom Domains `help.academorix.com` and `docs.academorix.com` (or add them by hand as in
   step 3, on `academorix-docs`). Nobody adds a DNS record by hand.
   - Check: `https://help.academorix.com/robots.txt` allows crawling and names the sitemap;
     `https://help.academorix.com/sitemap.xml` lists the English articles;
     `curl -sI https://docs.academorix.com/start` answers `301` with
     `location: https://help.academorix.com/start`.
   - Turn on the in-app **Help** links: the platform setting `support.helpCentre.url` is empty by
     default (ACA-2124: until the Help Centre serves this host, the console and the phone app show
     no Help Centre link and no article list). Once the checks above pass, set it to
     `https://help.academorix.com` (operator, platform scope); its `/<lang>/articles/<id>` and
     `/<lang>/search` links land on the right pages (`apps/academorix/docs/src/functions/article-ids.function.mjs`).
6. **Search engines (optional).** Google Search Console → the `academorix.com` domain property
   (verified by DNS) → **Sitemaps** → add `https://help.academorix.com/sitemap.xml`. Same in Bing
   Webmaster Tools.
7. **Uptime (optional).** Better Stack → add an HTTP monitor for `https://help.academorix.com/`.
8. **Translations.** `apps/academorix/docs/translations.md` lists every article waiting for a native Arabic
   and Russian translation, and the interface words waiting for a native review.

## Manual deploy (Actions down)

From a clean checkout of the commit to ship, with Infisical signed in:

```bash
pnpm academorix deploy frontends staging docs
pnpm academorix deploy frontends prod docs     # asks you to type the commit
```

## Rollback

Cloudflare → **Workers & Pages** → `academorix-docs` → **Deployments** → pick the previous
version → **Rollback**, or `pnpm --filter @academorix/docs exec wrangler rollback` (add
`--env staging` for staging). Content changes need no other step: there is no cache to purge.

## Content and the assistant

The MDX is also the source of the assistant's help answers: after changing an article, regenerate and commit the corpus as described in `apps/academorix/docs/README.md`, "One source with the assistant's help answers".
