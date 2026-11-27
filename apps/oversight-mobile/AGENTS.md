# apps/oversight-mobile — agent guide

The Oversight app on phones and tablets (REMAINING-TASKS 21.6): one Expo app with two homes, the
inspector's (their route) and the official's (the day in their reach), on sample data first. Read
`docs/standards/ui.md` and `apps/oversight/AGENTS.md` first: every rule there holds here unless it is
named below.

## Its own exceptions to the root AGENTS.md

- **Rule 1** (hooks from `@academorix/api/react`): this app reads `@academorix/oversight-api/react`,
  the Oversight contract, like the web app. Only `lib/api.ts` imports an adapter
  (`scripts/check-no-fixtures.mjs`).
- **Rule 6** (Uniwind + HeroUI Native, tokens from `global.css`): as written, with the Oversight web
  app's status tones (`lib/map-view.ts`) and its catalogue (`locales/<lang>/oversight.json`, keys
  `oversight.mobile.*` for the app's own words).
- **Rule 7** (native feel): as written; the map board has no large title (the map is the screen).
- **ADR 0005 and 0009** (passkeys and social sign-in on the phone app): not here. Officials sign in
  through their authority (the platform realm); until that is built the sample world's officials
  are chosen on the sign-in screen (`useDemo`).
- **No named record on the phone** unless the owner says so: the fixture keeps demo writes in memory
  (`storage: null`), nothing is cached to disk, no child appears by name or picture.

## Rules

1. **Tablet panes** (`components/split-view.tsx`, `lib/layout.ts`): a board is a list and its record
   side by side from 600 wide, one pane below. The width decides, never the device.
2. **The map** (`components/oversight-map.tsx`): MapLibre Native with the web map's styles. Places
   only, never a person. Every pin has a shape, an icon and words; the list beside the map holds
   every place, so the map is never the only way to reach one. Native ornaments take physical
   sides: mark such a line `rtl-physical:`.
3. **Right to left** (`lib/i18n.tsx`): the direction comes from `lib/locales.ts`; a switch of
   direction saves the language, covers the screen and reloads. Logical classes only (`ms-`, `pe-`,
   `start-`, `end-`, `border-e`); a pointing glyph mirrors (`ForwardChevron`).
4. **Words of a jurisdiction** come from the profile: `{Inspections}`, `{inspector}`, `{area}`
   (`lib/terms.ts`), `useI18n().band()`. Never write "inspection", "licence" or a band word.
5. **Languages**: English, Arabic and Russian; `lib/catalogue-keys.test.ts` fails when a key the app
   reads is missing in one of them.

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
