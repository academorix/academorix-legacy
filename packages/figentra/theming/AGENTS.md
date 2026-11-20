# @academorix/theming — agent rules

- The package names no academy, typeface or product. Fonts and presets are passed in by the app.
- Every output must pass the WCAG AA contrast gate. Do not lower a threshold to make a palette pass.
- Do not hand-edit the generated files (`css/` except `controls.css` and `controls-rows.css`, and
  `src/presets/generated/`). Run `build:tokens`. `css/controls.css` and `css/controls-rows.css` are
  hand-written (the C look, rules C1 to C10, one look in two files that are always imported in that order)
  and `build:tokens` never touches them.
- The email palette is hex. When the brand tokens change, the drift test must go green; update
  `src/tokens.ts` through the build, never by editing the test.
- Use only the exports in `package.json`.
- Never import from `services/` or `apps/`.

## PII

none | — | —

The Appearance Preference (light or dark, colour preset) belongs to a member. It is not personal data.
The settings service stores it; this package only renders it.
