# @academorix/brand — agent rules

- Do not hand-edit `tokens.css`, `native.css`, `patterns.css` or the logo and pattern assets. They are
  generated in the Brand repository and copied here. Regenerate there, then copy the same files.
- Do not hand-edit `assets/avatars/*.svg` or `docs/generated/avatars.html` either: they are drawn by
  `apps/mobile/lib/default-avatar-set.test.ts` (README, "Default avatars").
- Do not use the placeholder crest (`assets/crest.placeholder.svg`) as a favicon or a shipped crest.
  Tenants override the crest slot.
- Use only the exports in `package.json`. Consumers reference assets by `./assets/*`.
- The package has no runtime logic beyond the typed exports (`pictograms.ts`, `card-frames.ts`, and so
  on). Keep it that way; a new rule belongs in the consuming package.
- Never import from `services/` or `apps/`.

## PII

none | — | —
