# apps/sites - agent guide

## What it is

One multi-tenant Worker that renders every academy's public website (ADR 0021). The request `Host` is the
only input: `GET /sites/resolve?host=` answers the academy's public branding and its published
`SiteDocument`. Every miss is the same 404. Content is edited in the console (Settings, Website).

## Stack

Next.js (App Router) through OpenNext on Cloudflare Workers, React 19, `@academorix/api` (the HTTP client)
and `@academorix/domain` (the site document types). Detail: `README.md`, `docs/plans/sites-builder-2026-11-12.md`.

## Run and verify

```bash
pnpm --filter @academorix/sites dev            # Next on :3010; map <slug>.sites.academorix.test in /etc/hosts
pnpm --filter @academorix/sites typecheck
pnpm --filter @academorix/sites lint           # oxlint, RTL, illustrations
pnpm --filter @academorix/sites test           # node:test files under scripts/
pnpm --filter @academorix/sites build:cf       # Worker entry check, then the OpenNext build
pnpm --filter @academorix/sites format:check
```

## Rules from the root `AGENTS.md`

Read `/AGENTS.md` first. Here:

- 10 the academy comes from the host lookup in the API, never from this app or from a query.
- 8 no secrets: `SITES_REVALIDATE_TOKEN` is a Worker secret set by a human.
- 9 git and CI. 11 one UI, everywhere. Rules 1, 4, 5 and 6 are for the signed-in apps.
- The PII table is in `/AGENTS.md`. Read it there; never copy it into this file. Nothing but the published
  document and the academy's public branding reaches a page, a tag, JSON-LD, the sitemap or a share image:
  no person's name, photo or data. Content is plain text in allow-listed sections; never render HTML from it.

## UI rule

`docs/standards/ui.md` (academy websites and widgets) and the sites canvas boards. Only production is
indexable; every other environment is `noindex`.

## Where the hooks come from

None. This app does not use `@academorix/api/react`. It calls the API on the server through
`@academorix/api/http` (`lib/site.ts`, `lib/live.ts`, `lib/preview.ts`).

## Ownership

The sites revamp lane owns this app and the website builder screens it renders. Change a section or a layout
only with that lane. Types of the site document live in `@academorix/domain` (`site.ts`, `site-v2.ts`).
