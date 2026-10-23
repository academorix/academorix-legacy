# @academorix/sites — academy websites

One multi-tenant Cloudflare Worker (Next.js through OpenNext) that renders every academy's public
website (ADR-0021, row 15.22). The request `Host` is the only input: `GET /sites/resolve?host=`
on the API returns the academy's branding and its **published** `SiteDocument`; every miss is a
404. Content is edited in the console (Settings → Website) and is plain text in allow-listed
sections — this app never renders HTML from content.

| URL                    | Serves                                                          |
| ---------------------- | --------------------------------------------------------------- |
| `/`, `/programs`       | the page in the site's default language                         |
| `/ar/…`, `/en/…`, `/ru/…` | the page in that language (falls back per text to the default) |
| `/robots.txt`          | per host; closed for unknown or `noIndex` sites                 |
| `/sitemap.xml`         | per host; indexable pages with language alternates              |

| Variable              | Where   | Value                                                 |
| --------------------- | ------- | ----------------------------------------------------- |
| `ACADEMORIX_APP_ENV`  | runtime | `staging` / `production` (wrangler `vars`)            |
| `ACADEMORIX_API_URL`  | runtime | the Encore origin (wrangler `vars`; local: Encore)    |

```bash
pnpm --filter @academorix/sites dev       # http://<slug>.sites.academorix.test:3010 (map it in /etc/hosts) with a local API
pnpm --filter @academorix/sites build:cf  # Worker bundle
```

Owner steps before it goes live (row 3.14): pick and buy the sites apex, wildcard DNS +
Cloudflare for SaaS fallback origin pointing at this Worker, `routes` in `wrangler.jsonc`,
`envConfig().sites` per environment, and a deploy step in `tools/scripts/deploy-frontends.sh`.
