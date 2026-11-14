# Help Centre runbook (help.academorix.com)

The public Help Centre is `apps/docs` (Fumadocs + MDX on Next.js, served by a Cloudflare Worker
through OpenNext, like the landing). Production is **help.academorix.com**, staging
**staging.help.academorix.com**. App details: `apps/docs/README.md`.

Agents build, test and open PRs; deploys run from CI (`.github/workflows/frontends.yml` →
`tools/scripts/deploy-frontends.sh <env> docs`). Production runs only behind the `production`
GitHub Environment approval. Nothing below needs a secret value from an agent.

## What the Help Centre needs in Cloudflare

Only the Worker and its two Custom Domains. No KV namespace, no D1 database, no R2 bucket, no Worker
secret: every page is prerendered at build and served from the Worker's own static assets
(`apps/docs/open-next.config.ts`). The Worker's one variable, `ACADEMORIX_APP_ENV`, is in
`apps/docs/wrangler.jsonc` per environment.

| Environment | Worker | Custom Domain |
| --- | --- | --- |
| staging | `academorix-docs-staging` | `staging.help.academorix.com` |
| production | `academorix-docs` | `help.academorix.com` |

## Owner steps (once)

1. **DNS check, Cloudflare → academorix.com → DNS → Records.** Make sure there is **no** record
   named `help` or `staging.help`. A Worker Custom Domain creates its own record and fails when one
   exists. The wildcard `*` record for workspace hosts does not get in the way: an explicit Custom
   Domain wins over the console's `*.academorix.com/*` route (`docs/runbooks/domains.md` §1), and
   `help` is a reserved academy slug (`packages/academorix/domain/src/signup.ts`).
2. **CI token.** The `CLOUDFLARE_API_TOKEN` in the GitHub Environments `staging` and `production`
   is the one that already deploys the landing and the ops console (it created
   `staging.ops.academorix.com`). It needs *Workers Scripts: Edit* on the account and *Workers
   Routes / DNS: Edit* on the `academorix.com` zone; nothing to change if those deploys work.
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
   data is stored in the UAE (owner rule, 2026-11-12). The landing's privacy policy and DPA
   (`apps/web/lib/marketing/content/docs/legal.ts`, `REGION`) still name the EU (Ireland) from the
   pilot. Make them agree (move the legal text to the UAE once `prod-aws` serves production, or
   hold the Help Centre's production deploy) before step 5.
5. **Production.** GitHub → Actions → **frontends** → **Run workflow** → branch `main`, env `prod`,
   target `docs` → approve the `production` environment. This creates `academorix-docs` and the
   Custom Domain `help.academorix.com` (or add it by hand as in step 3, on `academorix-docs`).
   - Check: `https://help.academorix.com/robots.txt` allows crawling and names the sitemap;
     `https://help.academorix.com/sitemap.xml` lists the English articles.
   - The in-app **Help** panel already links here: the academy setting `support.helpCentre.url`
     defaults to `https://help.academorix.com`, and its `/<lang>/articles/<id>` and `/<lang>/search`
     links land on the right pages (`apps/docs/lib/article-ids.mjs`).
6. **Search engines (optional).** Google Search Console → the `academorix.com` domain property
   (verified by DNS) → **Sitemaps** → add `https://help.academorix.com/sitemap.xml`. Same in Bing
   Webmaster Tools.
7. **Uptime (optional).** Better Stack → add an HTTP monitor for `https://help.academorix.com/`.
8. **Translations.** `apps/docs/TRANSLATIONS.md` lists every article waiting for a native Arabic
   and Russian translation, and the interface words waiting for a native review.

## Manual deploy (Actions down)

From a clean checkout of the commit to ship, with Infisical signed in:

```bash
bash tools/scripts/deploy-frontends.sh staging docs
bash tools/scripts/deploy-frontends.sh prod docs     # asks you to type the commit
```

## Rollback

Cloudflare → **Workers & Pages** → `academorix-docs` → **Deployments** → pick the previous
version → **Rollback**, or `pnpm --filter @academorix/docs exec wrangler rollback` (add
`--env staging` for staging). Content changes need no other step: there is no cache to purge.

## Content and the assistant

The MDX under `apps/docs/content/docs` is also the source of the assistant's help answers
(`services/insights/assistant/generated/help-corpus.ts`). After changing an article, run
`pnpm --filter @academorix/backend help-corpus:gen` and commit the result; both
`pnpm --filter @academorix/docs test` and the backend's `help-corpus.test.ts` fail when it is stale.
