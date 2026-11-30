# @academorix/logic — agent rules

- Plain TypeScript in `./model`: no React, no DOM, no storage, no `fetch`. A hook or a store belongs
  in `./react` or `./native`, never in `./model`. `./native` takes the native module as an argument and imports nothing from React Native.
- Never import from `apps/` or `services/`. This package depends on `@academorix/domain` and
  nothing else; domain never imports it.
- A rule that already lives in `@academorix/domain` stays there (`firstNameOnly`, `isEmail`,
  `PHONE`, `currencyExponent`, `formatMoney`). Re-export it from here when callers want one
  import; never write a second copy.
- Money stays integer minor units. Display goes through `formatMoney`. No `/ 100` and no float
  scaling.
- A status tone is a meaning (`neutral`, `info`, `success`, `warning`, `danger`), not a colour.
  Apps map it to their own chip and keep their own words and icons; status is never colour alone.
  A table covers every status of its domain type (`satisfies Record<...>`), so a new status word in
  the domain fails the typecheck here.
- A copy that shows another tone than the table is written in `STATUS_TONE_DRIFT`; an app adopts
  that entry only after the Build Box has decided. Every other entry is the same in every copy.
- Every function has a test of its own. An adoption in an app is a swap with the same output.

## PII

None. Nothing here stores, logs or sends data; the functions take strings and return strings.
Initials are computed from a name the caller already has and are never kept.

## Tests

There is no DOM test environment in the workspace (no jsdom, no testing library). Keep each hook's
logic in a plain function that takes its environment (`settleAfter`, `subscribeMediaQuery`,
`observeInView`, `copyText`) and test that with fakes; test the hook itself by rendering it on the
server. Do not add a test dependency without the Build Box's yes.

## Lint rules that belong to this package

`packages/academorix/cli/src/core/scripts/check/check-shared-logic.script.mjs` (root script `pnpm academorix check shared-logic`, part of the Ops console's `lint`)
counts two things per file and freezes today's counts in `.generated/shared-logic-baseline.json`, which can
only shrink (`--write` after you remove a site): direct `Intl.*` / `toLocale*String` outside
`@academorix/i18n` and `@academorix/domain`, and `/ 100` beside minor or major units. Do not raise a
count; use `createFormatters` / `formatMoney` / `parseMinor`.
