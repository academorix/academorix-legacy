# @academorix/logic — agent rules

- Plain TypeScript in `./model`: no React, no DOM, no storage, no `fetch`. A hook or a store belongs
  in `./react` or `./native` (added with the hooks in step 3), never in `./model`.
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
