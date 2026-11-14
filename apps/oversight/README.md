# @academorix/oversight

Academorix Oversight: the command centre a sports authority uses to oversee the youth sports
academies in its jurisdiction. This app is the **beta demo**: the real front end on sample data,
shown with the permanent strip "Beta preview · sample data". No backend, no real person or academy.

Vite + React 19 + React Router, HeroUI v3 + HeroUI Pro, the brand tokens and the theming package:
the same stack and layout as `apps/operator` and `apps/console`.

## Run

```bash
pnpm --filter @academorix/oversight dev        # http://localhost:3400
pnpm --filter @academorix/oversight typecheck
pnpm --filter @academorix/oversight lint
pnpm --filter @academorix/oversight test
pnpm --filter @academorix/oversight build
```

## How it is put together

| Part | Where |
| --- | --- |
| Data | `@academorix/oversight-api`: screens call its hooks. `src/lib/backend.ts` builds the client and is the only file that imports an adapter |
| Switches | `VITE_OVERSIGHT_DATA_<DOMAIN>=fixture\|http` per domain (default `fixture`); see the package README |
| Authority brand | `src/lib/brand.tsx`: one colour and a heading face from the session's authority, turned into tokens by `@academorix/theming`. Status colours, privacy marks and data colours are not part of a brand |
| Jurisdiction | `src/lib/i18n.tsx`: the authority's profile decides the languages offered, the time zone and the words of its law. `useI18n().t` fills `{licence}`, `{Inspections}`, `{unit}`, `{minCount}` and the rest into every message |
| Strings | `packages/figentra/i18n/locales/{en,ar}/oversight.json` (keys `oversight.*`) |
| Navigation | `src/lib/nav.ts`: one entry per built section, filtered by the sections the server granted |
| Map | `src/components/map`: HeroUI Pro `Map` (MapLibre), lazy-loaded; tile styles only in `src/lib/map-config.ts` |
| Kit | `src/components/kit.tsx`: band and level chips, the privacy marks, bands bar, page states |

The demo menu (top bar) signs in as another sample official, shows the sample world as the second
invented authority, and resets the demo. It exists only while the session comes from the fixture
adapter.

## What the build lane needs

The app is **not in any workflow yet**. Nothing here deploys it; the build lane adds it to
`.github/workflows/frontends.yml` and `tools/scripts/deploy-frontends.sh` (a target beside
`operator`) and makes the first deploy.

| What | Value |
| --- | --- |
| Package filter | `@academorix/oversight` |
| Checks | `pnpm --filter @academorix/oversight typecheck`, `lint`, `test`; `pnpm --filter @academorix/oversight-api typecheck`, `lint`, `test` |
| Build command | `pnpm --filter @academorix/oversight build` (Vite, then `scripts/check-no-fixtures.mjs --dist`) |
| Output directory | `apps/oversight/dist` (static files; no source maps: `build.sourcemap` is `false`) |
| Wrangler config | `apps/oversight/wrangler.jsonc` |
| Deploy, demo address | `cd apps/oversight && pnpm exec wrangler deploy --env demo` (Worker `academorix-oversight-demo`) |
| Deploy, dev | `cd apps/oversight && pnpm exec wrangler deploy --env dev` (Worker `academorix-oversight-dev`, workers.dev only) |
| Secrets | none. No Infisical path, no `wrangler secret`, no binding, no Worker script |
| Environment variables | none are needed. The build reads only the optional switches below |
| Headers | `public/_headers` is copied into `dist` and read by Cloudflare static assets |
| Single-page fallback | `assets.not_found_handling: "single-page-application"` (deep links such as `/register/<slug>` open) |

Without `--env`, `wrangler deploy` reaches workers.dev only, never the demo address.

Optional switches, **all left unset for the demo** (unset means the sample data; `http` sends that
domain to an API that does not exist yet, and every call would answer `unavailable`):

`VITE_OVERSIGHT_DATA_SESSION`, `VITE_OVERSIGHT_DATA_OVERVIEW`, `VITE_OVERSIGHT_DATA_MAP`,
`VITE_OVERSIGHT_DATA_ENTITIES`, `VITE_OVERSIGHT_DATA_ACADEMIES`, `VITE_OVERSIGHT_DATA_INSPECTIONS`,
`VITE_OVERSIGHT_DATA_CASES`, `VITE_OVERSIGHT_DATA_SAFEGUARDING`, `VITE_OVERSIGHT_DATA_REPORTS`,
`VITE_OVERSIGHT_DATA_REQUESTS`, `VITE_OVERSIGHT_DATA_REGISTER`, `VITE_OVERSIGHT_DATA_PORTAL`,
`VITE_OVERSIGHT_DATA_ASSISTANT`.

What the pages load from outside their own address: the map's style from
`basemaps.cartocdn.com` and its tiles, glyphs and sprite from `tiles.basemaps.cartocdn.com`
(`src/lib/map-config.ts`). The Content-Security-Policy in `public/_headers` allows those two hosts
and nothing else, and no inline script. When the tile host changes, change both files.

## The demo address

Proposed address: **`https://oversight-demo.academorix.com`**.

It is a Cloudflare **Custom Domain** on the Worker `academorix-oversight-demo`, declared in
`wrangler.jsonc` (`env.demo`) the same way `ops.academorix.com` and `app.academorix.com` are
(`docs/runbooks/domains.md` §1b). **Nobody adds a DNS record by hand:** Cloudflare creates the
record and the certificate itself on the first deploy, because the `academorix.com` zone is on
the same account.

Who does what:

- **The build lane** wires CI and makes the first deploy (`wrangler deploy --env demo`).
- **The owner** says yes to the address and checks it. No secret and no value to give.

The owner's steps, in order:

1. **Agree the address.** Tell the build lane "yes, `oversight-demo.academorix.com`", or give
   another name. A different name is one line in `apps/oversight/wrangler.jsonc`
   (`env.demo.routes[0].pattern`).
2. **Check the name is free** (one minute, before the first deploy; a record with the same name
   makes the deploy fail):
   1. Open <https://dash.cloudflare.com> and choose the account **Academorix**.
   2. Click the domain **academorix.com**.
   3. In the left menu click **DNS**, then **Records**.
   4. Type `oversight-demo` in the search box above the table.
   5. The table must be empty. If a record shows, tell the build lane; do not delete it yourself
      unless you made it.
3. **Wait for the build lane's message** that the first deploy is done. Nothing to press.
4. **See what Cloudflare made** (optional):
   1. <https://dash.cloudflare.com> → account **Academorix** → **Workers & Pages** (left menu,
      under Compute).
   2. Click **academorix-oversight-demo**.
   3. Click **Settings**, then find **Domains & Routes**.
   4. It lists `oversight-demo.academorix.com` with the type **Custom domain**. Under
      **DNS → Records** of `academorix.com` there is now a row with the name `oversight-demo`,
      the content `academorix-oversight-demo` and the type shown as **Worker**, proxied. Cloudflare
      owns that row: it cannot be edited there, only removed with the Custom Domain.
5. **Check it is up:**
   1. Open <https://oversight-demo.academorix.com>. The sign-in page of the sample authority
      shows, with the strip "Beta preview · sample data" at the top and a padlock in the address
      bar. A new certificate can take up to 15 minutes; until then the browser may warn.
   2. Press **Continue with your NYSA account**. The command centre opens with a map.
   3. Open <https://oversight-demo.academorix.com/register>. The public register opens without
      signing in.
   4. In the top bar press **Demo**, then **Reset demo data**: you are back at the sign-in page.

If the address ever has to be added by hand instead (the route removed from `wrangler.jsonc`):
**Workers & Pages** → **academorix-oversight-demo** → **Settings** → **Domains & Routes** →
**Add** → **Custom domain** → type `oversight-demo.academorix.com` → **Add domain**. Cloudflare
adds the DNS record when you press that button.

To take the demo down: the same **Domains & Routes** list → the three dots beside
`oversight-demo.academorix.com` → **Delete**. The address stops answering and the DNS row goes
with it.

The demo is never listed in search (`X-Robots-Tag: noindex, nofollow`, the page's own robots tag
and `public/robots.txt`). Anyone who has the address can open it: it shows invented data only.
