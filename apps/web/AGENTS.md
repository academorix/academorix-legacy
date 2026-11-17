# apps/web - agent guide

## What it is

The public marketing site (the landing) at academorix.com: pages, pricing, resources, share and pay links,
the download page, forms. Copy comes from Sanity (`apps/studio`) with a committed fallback snapshot. It
holds no tenant data and no signed-in area.

## Stack

Next.js 16 (App Router), React 19, Sanity through `next-sanity`, HeroUI v3 and HeroUI Pro, deployed to
Cloudflare Workers through OpenNext (`wrangler.jsonc`). Detail and environment variables: `README.md`.

## Run and verify

```bash
pnpm --filter @academorix/web dev              # Next dev server (the Studio preview expects :3100)
pnpm --filter @academorix/web typecheck
pnpm --filter @academorix/web lint             # oxlint, cursors, RTL, illustrations
pnpm --filter @academorix/web test             # node:test files under scripts/
pnpm --filter @academorix/web build:cf         # OpenNext bundle; then smoke:cf runs it under local workerd
pnpm --filter @academorix/web format:check
```

## Rules from the root `AGENTS.md`

Read `/AGENTS.md` first. Here:

- 3 money in integer minor units (prices come from the pricing catalogue in `@academorix/domain`).
- 8 no secrets: `NEXT_PUBLIC_*` values are public; a Worker secret is set by a human.
- 9 git and CI. 10 a pay or share link carries only its own token; the tenant is never read from the request.
- 11 one UI, everywhere. Rules 1, 4, 5 and 6 are for the signed-in apps and do not apply here.
- The PII table is in `/AGENTS.md`. Read it there; never copy it into this file. No child's name, photo or
  data on a public page; analytics load only after consent.

## UI rule

`docs/standards/ui.md` is mandatory, with the website sections (frames, motion, grounds, languages). Brand
package and theming tokens only. Strings in English, Arabic and Russian today; the fifteen-language work
is deferred.

## Where the hooks come from

None. This app does not use `@academorix/api/react`. It reads the Encore API on the server through
`@academorix/api` and `@academorix/api/http` in `lib/` (`lib/pay/api.ts`, `lib/share/resolve.ts`).
`llms.txt` for the marketing site is served by this app and is its own file.

## Ownership

The landing revamp lane owns this app and the website control in `apps/operator` (the editable price
catalogue and the site's switches). Change a page only with that lane. The content model is mirrored field
for field in `apps/studio`: a schema change touches both, through the same lane.
