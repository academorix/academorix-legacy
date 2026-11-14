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

## Deploy

Static assets on Cloudflare (`wrangler.jsonc`: no Worker script, no API proxy, no secret). The build
lane owns pushes, CI and deploys. The owner's steps for the demo address are added with milestone 5.
