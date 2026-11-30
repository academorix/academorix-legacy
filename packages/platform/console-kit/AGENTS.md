# @academorix/console-kit — agent rules

The one home of the console parts that every web console shares (the Academorix console, Oversight,
Ops). Listed in `apps/academorix/docs/src/internal/standards/ui.md` §2. ACA-1292 moves the console originals here one part at a
time; the console keeps a thin re-export at the old path so its folder `index.ts` exports stay the same.

- Product-neutral: no Refine, no router, no `@academorix/domain`, no `@academorix/api`, no product
  API client and no product words. Text comes through props (or `@academorix/i18n` keys the caller
  passes); a part never hard-codes a sentence.
- HeroUI v3 and HeroUI Pro only, styled by `@academorix/theming` tokens and the theme's component
  layer (ui.md C10): a part never draws its own look for a control that has a library twin.
- A part that needs routing, a product query or a product overlay stays in the app as a thin
  wrapper over the kit part.
- Light, dark and right to left (logical sides only; `packages/academorix/cli/src/core/scripts/check/check-rtl.script.mjs`).
- Never import from `apps/` or `services/`.

## Parts here

| Part | File | Was |
| --- | --- | --- |
| List order for previous / next in a record drawer | `src/core/record-order.ts` | `apps/academorix/console/src/components/dashboard/drawer/record-order.ts`, `apps/oversight/oversight/src/components/kit-console/record-order.ts` |
| Live media query, the desktop-table breakpoint | `src/core/react/use-media-query.ts` | `apps/academorix/console/src/components/dashboard/crud/use-media-query.ts`, `apps/oversight/oversight/src/components/kit-console/use-media-query.ts` |

## PII

None. The list order holds record ids in memory only, for the life of the page; nothing is stored or
sent.
