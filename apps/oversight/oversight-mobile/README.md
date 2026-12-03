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
| The biometric lock: Face ID, Touch ID, the fingerprint or the passcode when the app opens on a kept session and after a short time away; nothing shows while locked or in the app switcher (flag `oversight-mobile.biometricUnlock`, off in production) | `components/session-lock.tsx`, `lib/session-lock.ts`, `lib/device/biometrics.ts`, `lib/flags.ts` | M0 (ACA-1325) |
| The official's home: the day brief on Today, the approvals inbox and the decision with step-up, open alerts (acknowledge; dismissing is on the console) | `src/components/brief/brief.tsx`, `src/app/approvals.tsx`, `src/app/approval/`, `src/app/alerts.tsx`, `src/app/alert/`, `src/app/step-up.tsx` | M3 (ACA-1331, ported by ACA-3950) |

M1 (the encrypted store, the outbox, push) and M2 (the inspector's visit flows) are their own issues
(ACA-1327, ACA-1329).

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

## Flags

`lib/flags.ts`. A part that touches signing in, a session or what the phone keeps ships off in
production and on in development and staging. A build names its environment with
`EXPO_PUBLIC_APP_ENV` (unset reads as production) and forces a flag with `EXPO_PUBLIC_FLAGS_ON` /
`EXPO_PUBLIC_FLAGS_OFF` (comma lists of keys; off wins).

| Flag | What it switches | Production |
| --- | --- | --- |
| `oversight-mobile.biometricUnlock` | The biometric lock (board OversightSignInStates, frames 5 and 6) | off |

## Checks

`pnpm typecheck`, `pnpm test` (layout, languages, terms, map, visits, academies, catalogue keys,
flags, the lock),
`pnpm lint` (oxlint, the adapter rule and the right-to-left rule). `node scripts/people-art.mjs`
regenerates the drawn characters from `apps/oversight/oversight/public/people`.
