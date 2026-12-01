# @academorix/theming — agent rules

- The package names no academy, typeface or product. Fonts and presets are passed in by the app.
- Every output must pass the WCAG AA contrast gate. Do not lower a threshold to make a palette pass.
- Do not hand-edit the generated files (`assets/css/` except `controls.css` and `controls-rows.css`, and
  `src/core/presets/generated/`). Run `build:tokens`. `assets/css/controls.css` and `assets/css/controls-rows.css` are
  hand-written (the C look, rules C1 to C10, one look in two files that are always imported in that order)
  and `build:tokens` never touches them.
- `assets/css/site/*.css` are hand-written too: parts of the academy sites' kit (`.ax`, `st-`) that the site's
  `styles/v3` imports in place (`@import "@academorix/theming/site/<sheet>.css";`) and its build-css.mjs
  inlines. Change a rule here, then run `node apps/sites/renderer/scripts/build-css.mjs` and commit the site's sheet.
- The generated files must match their generators. When the brand tokens (`src/core/semantic.ts`,
  `src/core/tokens.ts`) change, run `pnpm --filter @academorix/theming build:tokens` until the drift tests
  (`test/semantic.drift.test.ts`, `test/vendored.test.ts`) go green, never by editing the tests.
  The email palette is hex, computed by `toEmailPalette` in `src/core/email`.
- Use only the exports in `package.json`.
- Never import from `services/` or `apps/`.

## PII

none | — | —

The Appearance Preference (light or dark, colour preset) belongs to a member. It is not personal data.
The settings service stores it; this package only renders it.
