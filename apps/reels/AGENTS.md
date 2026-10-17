# @academorix/reels — agent guide

Remotion project for the launch campaign. Read `README.md` first. Never deployed; renders land in `out/` (gitignored).

## Rules

1. **Data-driven.** Copy lives in `content/` and passes `src/content/schema.ts`; compositions never hard-code feature
   copy. Fixed campaign facts (trial, prices, date, URL) live in `src/content/strings.ts` only.
2. **Brand.** Colours are `@academorix/brand` CSS variables (`C` in `src/brand/theme.tsx`); timing comes from
   `src/brand/motion.json` (the kit's file, verbatim). Enter ease-burst, exit ease-drive at 0.7×, the 12° lean.
   The marks (outlined SVGs) never animate. No glass, blur or top-line highlights. Volt is never a background.
3. **Animation** is frame-driven (`useCurrentFrame` + `interpolate`); never CSS transitions or keyframes.
4. **Languages.** EN and AR are separate compositions. Arabic is RTL with Latin digits; mirror direction with `dir`
   from `useLang()` and logical CSS (`insetInlineStart`, `paddingInline`). `check-rtl` runs in `lint`.
5. **Safe areas.** Lay out inside `FORMATS[...].safe`; 9:16 keeps the top 14 % and bottom 20 % clear.
6. **Secrets.** None. `scripts/voice.mjs` runs Amazon Polly through the `aws` CLI on the human's own login
   (`AWS_PROFILE`, default `academorix`); never write AWS credentials anywhere.
7. **Look at your work.** `node scripts/render.mjs frames <id> <f,f,…>` and view the PNGs before calling it done.

## Verify

```sh
pnpm --filter @academorix/reels typecheck && pnpm --filter @academorix/reels lint && pnpm --filter @academorix/reels test
pnpm --filter @academorix/reels render:one FeatureReel f01-one-system en
```

## PII

| Data | Where | Notes |
| --- | --- | --- |
| none | — | Captures and kit screens show placeholder data only (`[Academy]`, `[N]`, fake names). A capture with a real person's data, or a minor's photo, must not be added. |
