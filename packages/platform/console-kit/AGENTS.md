# @academorix/console-kit — agent rules

The one home of the console parts that every web console shares (the Academorix console, Oversight,
Ops). Listed in `apps/academorix/docs/src/internal/standards/ui.md` §2. ACA-1292 moves the console originals here one part at a
time; the console keeps a thin re-export or wrapper at the old path so its folder `index.ts` exports
stay the same.

- Product-neutral: no Refine, no router, no `@academorix/domain`, no `@academorix/api`, no product
  API client and no product words. Text comes through props, or through `ConsoleKitProvider`
  (`src/kit-text.tsx`), which each app mounts once inside its language provider with the words from
  its own catalogue; a part never hard-codes a sentence. A new word is a new field of
  `ConsoleKitText`, filled by every app that mounts the provider.
- HeroUI v3 and HeroUI Pro only, styled by `@academorix/theming` tokens and the theme's component
  layer (ui.md C10): a part never draws its own look for a control that has a library twin.
- A part that needs routing, a product query or a product overlay stays in the app as a thin
  wrapper over the kit part (Oversight's `components/sub-page-header.tsx` wires the router into
  `SubPageHeader`).
- Every app that draws a kit part lists `@source "../../../packages/figentra/console-kit/src";` in
  its stylesheet, so Tailwind writes the parts' classes.
- Light, dark and right to left (logical sides only; `packages/academorix/cli/src/core/scripts/check/check-rtl.script.mjs`).
- Never import from `apps/` or `services/`.

## Parts here

| Part | File | Was |
| --- | --- | --- |
| List order for previous / next in a record drawer | `src/core/record-order.ts` | `apps/academorix/console/src/components/dashboard/drawer/record-order.ts`, `apps/oversight/oversight/src/components/kit-console/record-order.ts` |
| Live media query, the desktop-table breakpoint | `src/core/react/use-media-query.ts` | `apps/academorix/console/src/components/dashboard/crud/use-media-query.ts`, `apps/oversight/oversight/src/components/kit-console/use-media-query.ts` |
| The kit's words (`ConsoleKitProvider`, `useKitText`) | `src/kit-text.tsx` | new |
| Icon-only button with its name in a tooltip | `src/icon-button.tsx` | `apps/oversight/oversight/src/components/kit-console/icon-button.tsx` |
| Empty state | `src/empty-state.tsx` | `apps/academorix/console/src/components/platform/empty-state.tsx` (now a wrapper adding the brand pictogram / spot illustration), `apps/oversight/oversight/src/components/kit-console/empty-state.tsx` |
| Status, eligibility and attention chips | `src/status-chip.tsx` | `apps/academorix/console/src/components/platform/status.tsx` (now a wrapper adding the catalogue word), `apps/oversight/oversight/src/components/kit-console/status-chip.tsx` |
| Inline help, locked reason, label with help | `src/inline-help.tsx` | `apps/oversight/oversight/src/components/kit-console/inline-help.tsx` |
| Page frame and page header | `src/page-header.tsx` | `apps/oversight/oversight/src/components/kit-console/page-header.tsx` |
| Sub-page back header, `hasInAppPrevious` | `src/sub-page-header.tsx` | `apps/oversight/oversight/src/components/kit-console/sub-page-header.tsx`, `apps/academorix/console/src/components/platform/sub-page-back.ts` (now a re-export) |
| Previous / next in a record drawer | `src/record-pager.tsx` | `apps/oversight/oversight/src/components/kit-console/record-pager.tsx` |

Still local copies in `apps/oversight/oversight/src/components/kit-console/` (the list group, next): the
resource table, the summary table, the cursor list and its foot, the table memory, the column
customizer, the filters and the error state. They lean on Oversight's overlay sheet, picker, card
row, density, formatters and error reading, which move with them. The console's own inline help,
page shell and sub-page header are richer than the Oversight parts above and still draw themselves.

## PII

None. The list order holds record ids in memory only, for the life of the page; nothing is stored or
sent. The parts draw what the caller hands them and keep nothing.
