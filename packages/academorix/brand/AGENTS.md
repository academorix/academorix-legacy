# @academorix/brand — agent rules

- Do not hand-edit `assets/css/tokens.css`, `assets/css/native.css`, `assets/css/patterns.css` or the logo and pattern assets. They are
  generated in the Brand repository and copied here. Regenerate there, then copy the same files.
- Do not hand-edit `assets/css/avatars.css`, `assets/avatars/*.svg` or `assets/docs/generated/avatars.html` either:
  they are drawn from `src/core/avatars.ts` by `apps/academorix/mobile/src/functions/__tests__/default-avatar-set.test.ts` (README,
  "Avatars"). A new part is added to `src/core/avatar-parts.ts` (or a theme or badge to
  `src/core/avatar-overlays.ts`) in materials only, so both styles get it, and to the matching allow-list in
  `@academorix/domain`, in the grammar of `assets/docs/standards/ui.md`, "Avatars": friendly, never a
  likeness of a person.
- Do not hand-edit `assets/css/illustrations.css`, `assets/illustrations/*.svg` or
  `assets/docs/generated/illustrations.html`: they are drawn from `src/core/illustrations.ts` by
  `apps/academorix/mobile/src/functions/__tests__/illustration-set.test.ts` (README, "Illustrations"). A new illustration is added to
  `src/core/illustrations.ts` in the grammar of `assets/docs/standards/ui.md`, "Illustrations".
- Do not hand-edit `assets/css/ai.css` or `assets/ai/*.svg`: they are drawn from `src/core/ai-mark.ts` by
  `apps/academorix/mobile/src/functions/__tests__/ai-mark-set.test.ts` (README, "Academorix AI"). AI never shows as a stock
  sparkle; it is this mark, in the rule of `assets/docs/standards/ui.md`, "Academorix AI".
- Do not use the placeholder crest (`assets/crest.placeholder.svg`) as a favicon or a shipped crest.
  Tenants override the crest slot.
- Use only the exports in `package.json`. Consumers reference assets by `./assets/*`.
- The package has no runtime logic beyond the typed exports (`src/core/pictograms.ts`, `src/core/illustrations.ts`, `src/core/ai-mark.ts`, `src/core/avatars.ts`, `src/core/avatar-parts.ts`, `src/core/avatar-overlays.ts`,
  `src/core/card-frames.ts`, and so on). Keep it that way; a new rule belongs in the consuming package.
- Never import from `services/` or `apps/`.
- Key green is the mark token (`--mark`: volt-700 on light, volt on dark), never a new colour. A
  place that cannot read `var(--mark)` (boot splash, e-mail, OG image, native config) hard-codes
  `KEY_GREEN` from `src/core/key-green.ts` and is listed in `KEY_GREEN_COPIES`; `key-green.test.mjs` fails
  when a copy drifts from the tokens (ACA-1289).

## PII

none | — | —
