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

Data: `VITE_OVERSIGHT_DATA=fixture` (default) is the demo on sample data; `VITE_OVERSIGHT_DATA=http` calls the
server (`VITE_OVERSIGHT_API_URL`, default `/api`) and the build holds no fixture code. To try the HTTP adapter in a browser
with no backend (development only), add `VITE_OVERSIGHT_MOCK=1`: the page answers its own calls from the package's mock
server. See `AGENTS.md` and `docs/specs/oversight-api.md` 7.9.

## How it is put together

| Part | Where |
| --- | --- |
| Data | `@academorix/oversight-api`: screens call its hooks. `src/lib/backend.ts` builds the client (`loadApi`, awaited before the first render) and is the only file that imports an adapter; the fixture is loaded only in fixture mode |
| Switches | `VITE_OVERSIGHT_DATA_<DOMAIN>=fixture\|http` per domain (default `fixture`); see the package README |
| Authority brand | `src/lib/brand.tsx`: one colour and a heading face from the session's authority, turned into tokens by `@academorix/theming`. Status colours, privacy marks and data colours are not part of a brand |
| Jurisdiction | `src/lib/i18n.tsx`: the authority's profile decides the languages offered, the time zone and the words of its law. `useI18n().t` fills `{licence}`, `{Inspections}`, `{unit}`, `{minCount}` and the rest into every message |
| Strings | `packages/figentra/i18n/locales/<code>/oversight.json` (keys `oversight.*`; `en` is the source, `ar` is complete, the other thirteen of the fifteen languages arrive from the translation run and may be partial; `oversight-coverage.json` is generated). `src/lib/locales.ts` is the one registry of the fifteen languages; how to add one: `docs/standards/oversight-languages.md` |
| Navigation | `src/lib/nav.ts`: the rail of board CcRail, one entry per built section, filtered by the sections the server granted; `nav.test.ts` checks the order, that nothing is listed twice and that every item has a route |
| Fonts | Barlow (UI, amounts), Barlow Condensed 800 and 900 italic (display and big figures), Geist and Geist Mono (codes and references; the two Mono files are copied into `public/fonts/files`, SIL OFL), Tajawal / Changa for Arabic, and per script (all self-hosted, `public/fonts/README.md`): Noto Sans Arabic (Urdu), Vazirmatn (Persian), Noto Sans Devanagari / Bengali / Malayalam / SC, Roboto and Roboto Condensed (Cyrillic) |
| Map | `src/components/map`: HeroUI Pro `Map` (MapLibre), lazy-loaded; tile styles only in `src/lib/map-config.ts` |
| Kit | `src/components/kit.tsx`: band and level chips, the privacy marks, bands bar, page states |

The demo menu (top bar) signs in as another sample official, shows the sample world as the second
invented authority, and resets the demo. It exists only while the session comes from the fixture
adapter.

## Routes

Signed in, inside the shell (the rail of board CcRail: one unnamed group, then Work and Insight; a
section the server does not grant is not listed, and an address of a section that is not theirs
sends the official to the first page they may open). Every screen is its own lazy chunk.

| Address | Screen | Section |
| --- | --- | --- |
| `/` | Command centre | wall |
| `/wall` | The wall (1920 x 1080, outside the shell) | wall |
| `/overview` | Overview | overview |
| `/national` | National view | national |
| `/academies`, `/academies/compare`, `/academies/:academyId/:tab?` | Academies, compare, an academy | academies |
| `/map` | Map (a workspace) | map |
| `/alerts` | Alerts | alerts |
| `/calls` | Caller lookup | calls |
| `/audit` | Audit workspace | audit |
| `/standards`, `/standards/publish`, `/standards/score`, `/standards/:standardId`, `/rulebook` | Standards, publishing, how the score works, one standard, the rulebook | standards |
| `/evidence`, `/evidence/:itemId` | Evidence queue and review | any official |
| `/inspections`, `/inspections/route`, `/inspections/:inspectionId/checklist`, `/corrective`, `/corrective/:actionId` | Inspections, a day's route, the visit checklist, corrective actions | inspections |
| `/cases`, `/cases/ladder`, `/cases/:caseId`, `/cases/:caseId/appeal` | Cases, the ladder, a case, an appeal | cases |
| `/safeguarding`, `/safeguarding/referral` | Safeguarding, the referral hand-off | safeguarding |
| `/participation` | Participation and the pathway view | participation |
| `/reports`, `/reports/minister` | Reports, the minister's report | reports |
| `/requests`, `/requests/new`, `/requests/:requestId`, `/requests/:requestId/view` | Named record requests | requests |
| `/pilot/setup/:step?` | Pilot set-up (six steps) | settings |
| `/pricing`, `/pilot/invite` | Open Settings "Plan and contract", the fifth set-up step | redirects |
| `?settings=<section>` on any address | Settings window (officials, approvals, audit, brand, connections, boundaries, sign-in, plan) | settings |
| `/assistant` | Lands on the official's home with the Assistant open | assistant |

Outside the shell, with no sign-in or with the demo's:

| Address | Screen |
| --- | --- |
| `/register`, `/register/:slug` | The public register |
| `/portal`, `/portal/report`, `/portal/api` | The academy portal, the quarterly report, the import API guide |
| `/academy-side/*` | The academy's side (sample pages of the academy's own console) |
| `/inspector/*` | The inspector's app (visits, findings, outbox, account, a visit, a finding, a photo, the sign-off) |
| `/beta`, `/beta/request`, `/beta/invitation` | The beta's own pages |

The demo menu opens every side door above (register, portal, import API, academy's side, inspector
app, beta, pilot set-up, pricing), lists every sample official of the authority shown, switches the
authority, switches on the states of the product (first run and the others) and resets the demo:
"Reset demo data" returns the whole stored state of every domain to a fresh one.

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
`VITE_OVERSIGHT_DATA_ASSISTANT`, `VITE_OVERSIGHT_DATA_SETUP`, `VITE_OVERSIGHT_DATA_ACCESS`,
`VITE_OVERSIGHT_DATA_AUDIT`, `VITE_OVERSIGHT_DATA_SETTINGS`, `VITE_OVERSIGHT_DATA_STANDARDS`,
`VITE_OVERSIGHT_DATA_EVIDENCE`, `VITE_OVERSIGHT_DATA_ALERTS`, `VITE_OVERSIGHT_DATA_ONBOARDING`,
`VITE_OVERSIGHT_DATA_ACADEMYSIDE`, `VITE_OVERSIGHT_DATA_ACADEMY_RECORD`,
`VITE_OVERSIGHT_DATA_PARTICIPATION`, `VITE_OVERSIGHT_DATA_CALLS`.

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
