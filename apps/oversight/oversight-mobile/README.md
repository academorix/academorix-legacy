# Academorix Oversight (mobile)

Oversight, the authorities' command centre, on the phone and the tablet. Expo (SDK 58, the new
architecture), Expo Router with native tabs, HeroUI Native and Uniwind, MapLibre Native for the map.

## What is here

| Piece | Where | Milestone |
| --- | --- | --- |
| Workspace, shell, providers, theme, fonts per script, session gate, the sample officials' sign-in | `src/app/_layout.tsx`, `src/app/index.tsx`, `src/app/sign-in.tsx`, `lib/` | M0 (the part M4 needs) |
| Tablet panes: Today, Academies and the Map split from 600 wide | `src/components/split-view/split-view.tsx`, `src/functions/layout.function.ts` | M4 |
| The map: academies by band and today's visits in order, with a list beside it | `src/components/oversight-map/oversight-map.tsx`, `app/(tabs)/map` | M4 |
| Arabic right to left: the language sheet, the reload that mirrors, Arabic and Cyrillic type | `src/app/language.tsx`, `src/components/i18n/i18n.tsx`, `src/functions/typography.function.ts` | M4 |

M1 (the encrypted store, the outbox, push), M2 (the inspector's visit flows) and M3 (approvals with
step-up, alerts, the brief) are their own issues (ACA-1327, ACA-1329, ACA-1331).

## Run it

MapLibre is a native module, so the map needs the app's own build (Expo Go shows the list and says
the map needs the full app):

```bash
cd apps/oversight/oversight-mobile
npx expo run:ios        # the iOS simulator (an iPad simulator for the panes)
npx expo run:android    # the Android emulator
```

The data is the Oversight sample world (`@academorix/oversight-api/fixture`), the same as the web
demo; nothing is kept on the phone between launches.

## Checks

`pnpm typecheck`, `pnpm test` (layout, languages, terms, map, visits, academies, catalogue keys),
`pnpm lint` (oxlint, the adapter rule and the right-to-left rule). `node scripts/people-art.mjs`
regenerates the drawn characters from `apps/oversight/oversight/public/people`.
