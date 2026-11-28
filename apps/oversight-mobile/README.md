# Academorix Oversight (mobile)

Oversight, the authorities' command centre, on the phone and the tablet. Expo (SDK 58, the new
architecture), Expo Router with native tabs, HeroUI Native and Uniwind, MapLibre Native for the map.

## What is here

| Piece | Where | Milestone |
| --- | --- | --- |
| Workspace, shell, providers, theme, fonts per script, session gate, the sample officials' sign-in | `app/_layout.tsx`, `app/index.tsx`, `app/sign-in.tsx`, `lib/` | M0 (the part M4 needs) |
| Tablet panes: Today, Academies and the Map split from 600 wide | `components/split-view.tsx`, `lib/layout.ts` | M4 |
| The map: academies by band and today's visits in order, with a list beside it | `components/oversight-map.tsx`, `app/(tabs)/map` | M4 |
| Arabic right to left: the language sheet, the reload that mirrors, Arabic and Cyrillic type | `app/language.tsx`, `lib/i18n.tsx`, `lib/typography.ts` | M4 |
| The official's home: the day brief on Today, the approvals inbox and the decision with step-up, open alerts (acknowledge, dismiss) | `components/brief.tsx`, `app/approvals.tsx`, `app/approval/`, `app/alerts.tsx`, `app/alert/`, `app/step-up.tsx` | M3 (ACA-1331) |

M1 (the encrypted store, the outbox, push) and M2 (the inspector's visit flows) are their own issues
(ACA-1327, ACA-1329).

## Run it

MapLibre is a native module, so the map needs the app's own build (Expo Go shows the list and says
the map needs the full app):

```bash
cd apps/oversight-mobile
npx expo run:ios        # the iOS simulator (an iPad simulator for the panes)
npx expo run:android    # the Android emulator
```

The data is the Oversight sample world (`@academorix/oversight-api/fixture`), the same as the web
demo; nothing is kept on the phone between launches.

## Checks

`pnpm typecheck`, `pnpm test` (layout, languages, terms, map, visits, academies, catalogue keys),
`pnpm lint` (oxlint, the adapter rule and the right-to-left rule). `node scripts/people-art.mjs`
regenerates the drawn characters from `apps/oversight/public/people`.
