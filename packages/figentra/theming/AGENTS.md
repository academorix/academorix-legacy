# @academorix/theming — agent rules

- The package names no academy, typeface or product. Fonts and presets are passed in by the app.
- Every output must pass the WCAG AA contrast gate. Do not lower a threshold to make a palette pass.
- Do not hand-edit the generated files (`css/`, `src/presets/generated/`). Run `build:tokens`.
- The generated files must match their generators. When the brand tokens (`src/core/semantic.ts`,
  `src/core/tokens.ts`) change, run `pnpm --filter @academorix/theming build:tokens` until the drift tests
  (`test/semantic.drift.test.ts`, `test/vendored.test.ts`) go green, never by editing the tests.
  The email palette is hex, computed by `toEmailPalette` in `src/email`.
- Use only the exports in `package.json`.
- Never import from `services/` or `apps/`.

## PII

none | — | —

The Appearance Preference (light or dark, colour preset) belongs to a member. It is not personal data.
The settings service stores it; this package only renders it.
