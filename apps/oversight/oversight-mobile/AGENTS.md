# apps/oversight/oversight-mobile — agent guide

The Oversight app on phones and tablets (REMAINING-TASKS 21.6): one Expo app with two homes, the
inspector's (their route) and the official's (the day in their reach), on sample data first. Read
`apps/academorix/docs/src/internal/standards/ui.md` and `apps/oversight/oversight/AGENTS.md` first: every rule there holds here unless it is
named below.

## Its own exceptions to the root AGENTS.md

- **Rule 1** (hooks from `@academorix/api/react`): this app reads `@academorix/oversight-api/react`,
  the Oversight contract, like the web app. Only `src/functions/api.function.ts` imports an adapter
  (`scripts/check-no-fixtures.mjs`).
- **Rule 6** (Uniwind + HeroUI Native, tokens from `global.css`): as written, with the Oversight web
  app's status tones (`src/functions/map-view.function.ts`) and its catalogue (`locales/<lang>/oversight.json`, keys
  `oversight.mobile.*` for the app's own words).
- **Rule 7** (native feel): as written; the map board has no large title (the map is the screen).
- **ADR 0005 and 0009** (passkeys and social sign-in on the phone app): not here. Officials sign in
  through their authority (the platform realm); until that is built the sample world's officials
  are chosen on the sign-in screen (`useDemo`).
- **No named record on the phone** unless the owner says so: the fixture keeps demo writes in memory
  (`storage: null`), no child appears by name or picture. What the phone keeps for working without
  a signal (M1, ACA-1327) lives only in the data layer's encrypted store (rule 6 below), never in a
  plain file, `AsyncStorage` or the query cache.

## Rules

1. **Tablet panes** (`src/components/split-view/split-view.tsx`, `src/functions/layout.function.ts`): a board is a list and its record
   side by side from 600 wide, one pane below. The width decides, never the device.
2. **The map** (`src/components/oversight-map/oversight-map.tsx`): MapLibre Native with the web map's styles. Places
   only, never a person. Every pin has a shape, an icon and words; the list beside the map holds
   every place, so the map is never the only way to reach one. Native ornaments take physical
   sides: mark such a line `rtl-physical:`.
3. **Right to left** (`src/components/i18n/i18n.tsx`): the direction comes from `src/functions/locales.function.ts`; a switch of
   direction saves the language, covers the screen and reloads. Logical classes only (`ms-`, `pe-`,
   `start-`, `end-`, `border-e`); a pointing glyph mirrors (`ForwardChevron`).
4. **Words of a jurisdiction** come from the profile: `{Inspections}`, `{inspector}`, `{area}`
   (`src/functions/terms.function.ts`), `useI18n().band()`. Never write "inspection", "licence" or a band word.
5. **Languages**: English, Arabic and Russian; `src/functions/__tests__/catalogue-keys.test.ts` fails when a key the app
   reads is missing in one of them.
6. **The data layer** (`lib/data/`, `lib/outbox/`, `lib/device/`; M1, ACA-1327): one SQLCipher file
   (`expo-sqlite` with `useSQLCipher`) under a 32-byte key made on the phone and kept in SecureStore
   (`WHEN_UNLOCKED_THIS_DEVICE_ONLY`); a build with no cipher keeps nothing on disk (a database in
   memory). Schema steps in `src/functions/data/migrations.function.ts` are numbered and never edited once shipped.
   Writes made without a signal go through the outbox (`useDataLayer().layer.enqueue`): one
   idempotency key per item, one item on its way at a time, in order per record, back-off with
   jitter, paused for a session or a step-up. Sign-out is held while the outbox holds anything,
   then deletes the file and the key. Push, location, files and realtime sit behind interfaces
   (`lib/device/`); the demo and the tests use the fakes, a device build on the real API the
   phone's (`src/functions/data/services.function.ts`). Everything but `native.ts` and `services.ts` / `provider.tsx`
   is pure TypeScript and tested in node (`pnpm test`, property tests in `outbox.property.test.ts`).

7. **The biometric lock** (`components/session-lock.tsx`, rules in `lib/session-lock.ts`; flag
   `oversight-mobile.biometricUnlock`, off in production, `lib/flags.ts`): a session the app finds
   when it opens is locked; a sign-in made in this run is not; after `LOCK_AFTER_MS` away it locks
   again. Nothing of the app shows while locked, while the app is away (the switcher's picture) or
   before the phone says what it unlocks with. The phone checks the person
   (`expo-local-authentication` through `@academorix/identity`'s gate): nothing is sent or kept, and
   the lock never ends or extends the server's session. A phone with no passcode cannot be locked,
   so the lock does not apply there. A new HIGH part gets its own flag in `lib/flags.ts`, off in
   production.

8. **The official's home** (`src/components/brief/`, `src/app/approvals.tsx`, `src/app/approval/`,
   `src/app/alerts.tsx`, `src/app/alert/`, `src/app/step-up.tsx`; M3, ACA-1331): Today opens with the
   day brief (`useDayBrief`), urgent lines first, each a word, an icon and a count; approvals and
   alerts open their own boards, cases, requests and evidence say they are the web's. The approvals
   inbox is `useMyApprovalPages` (soonest to run out first); a decision (`useDecideApproval`, one
   intent key per decision, the approval's `revision`) is a step-up call and needs a signal: it is
   never put in the outbox. Any read or write refused for a fresh code (`reauth_required`) or for the
   authority's second factor opens the step-up sheet once (`StepUpHost` in the root layout,
   `src/functions/step-up.function.ts`); after a right code the person presses again, nothing is
   replayed for them. The server decides when a code is needed (`OVERSIGHT_STEP_UP`); the phone only
   asks for it, so no switch of the app guards it. Open alerts are `useOpenAlerts` (`listAlerts`, tab
   `open`): acknowledge follows the row's `can`; dismissing is the console's (board
   OversightOfficialHome frame 5, ACA-3950), so an alert the row lets the official dismiss says only
   "Dismiss this alert from the console" (`alertActions`); assigning, the other tabs and the filters
   stay on the web. The app reads the authority's session only (`@academorix/oversight-api`), never
   an academy's. The rules are pure and tested in node (`src/functions/approvals.function.ts`,
   `src/functions/alerts.function.ts`, `src/functions/step-up.function.ts`,
   `src/functions/__tests__/official-home.test.ts`).

## Verify

```bash
pnpm --filter @academorix/oversight-mobile typecheck
pnpm --filter @academorix/oversight-mobile test
pnpm --filter @academorix/oversight-mobile lint
```

## PII

| Data | Where | Notes |
| --- | --- | --- |
| Sample officials' names and pictures | fixtures (fake), in memory | never written to the phone's disk |
| Academy places (branches) and today's visit places | fixtures (fake), in memory | places only, never a home or a live location |
| Outbox items, synced records (`syncPull`: the official's visits, packs, approvals), files to send | the encrypted store (SQLCipher file, key in SecureStore) | the signed-in official only; another official's file is deleted with its key at open; deleted with the key at sign-out |
| Database key | SecureStore, this device only, while unlocked | never in a file, log or the database; removed at sign-out |
| Push token | sent once to `registerPushDevice` | never kept on the phone or answered by the server; a push carries a change kind and read roots only |
| Position | read at a visit's start or close, handed to that call | never watched, kept or sent elsewhere; foreground only |
| Day brief, the approvals inbox, open alerts (M3) | react-query's memory only, never a file (the approvals the sync keeps are the encrypted store's, row above) | the signed-in official; counts, actions and academies, never a child; a restricted alert says only that it exists; reasons are screened for a person on the phone and by the server; no dismissal note is written on the phone |
| Step-up code (M3) | typed into the step-up sheet, sent once to `completeStepUp` | never kept, logged or cached; the sheet forgets it on every answer |
| Face, fingerprint or passcode (the biometric lock) | the phone's own check (`expo-local-authentication`) | never read by the app: it learns only yes or no; nothing is kept or sent |
