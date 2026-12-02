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
  `SubPageHeader`; its `hooks/use-cursor-list.ts` wires its API into `useCursorListView`; its
  `components/error-state/error-state.tsx` reads its errors into `ErrorNote`).
- The list parts (`ResourceTable`, `SummaryTable`, `Filters`, `ColumnCustomizer`, `LoadMoreFoot`,
  `PageSizePicker`) draw a few pieces through the app: `ConsoleKitProvider`'s `parts`
  (`src/kit-parts.tsx` `ConsoleKitParts`: the error state, the offline state, the paused line, the
  searchable picker, the sheet over the scrim) and `settings` (the person's density, the prefix
  of the localStorage key a table's layout is kept under). A new piece is a new field of
  `ConsoleKitParts`, filled by every app that draws a list part.
- Every app that draws a kit part lists the kit's `src` as an `@source` in its stylesheet (from
  `apps/<group>/<app>/src/styles/styles.css` that is `../../../../../packages/platform/console-kit/src`),
  so Tailwind writes the parts' classes; the app's stylesheet also styles the hooks the parts carry
  (`table__row--action`, `data-table--phone-scroll`, `card-row__content`, `overlay-scrim`,
  `overlay-panel`).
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
| The app's pieces and settings for the list parts (`ConsoleKitParts`, `ConsoleKitSettings`) | `src/kit-parts.tsx` | new |
| Rules of a cursor-paged list (rows, foot, auto-load, list key, selection note) | `src/core/cursor-list.ts` | `apps/oversight/oversight/src/functions/cursor-list.function.ts` (deleted; its test moved here) |
| Table memory (page size, hidden columns) | `src/core/table-memory.ts`, `src/core/react/use-table-memory.ts` | `apps/oversight/oversight/src/components/kit-console/table-memory.ts` |
| Cursor paging over the app's infinite query | `src/core/react/use-cursor-list.ts` | `apps/oversight/oversight/src/components/kit-console/use-cursor-list.ts` (Oversight's `hooks/use-cursor-list.ts` wires its API in) |
| Phone width | `src/core/react/use-phone.ts` | the `usePhone` of `apps/oversight/oversight/src/components/overlay/overlay.tsx` (now a re-export) |
| A card row that opens its target | `src/card-row.tsx` | `apps/oversight/oversight/src/components/card-row/card-row.tsx` (now a re-export) |
| A menu from a button, a sheet on a phone | `src/menu-button.tsx` | `apps/oversight/oversight/src/components/menu-button/menu-button.tsx` (now a re-export) |
| Error state look (`ErrorNote`) | `src/error-state.tsx` | `apps/oversight/oversight/src/components/kit-console/error-state.tsx` (Oversight's `components/error-state/error-state.tsx` reads the error) |
| Filters control | `src/filters.tsx` | `apps/oversight/oversight/src/components/kit-console/filters.tsx` |
| Column customizer | `src/column-customizer.tsx` | `apps/oversight/oversight/src/components/kit-console/column-customizer.tsx` |
| List foot and page size | `src/load-more-foot.tsx` | `apps/oversight/oversight/src/components/kit-console/load-more-foot.tsx` |
| Fixed read-only table | `src/summary-table.tsx` | `apps/oversight/oversight/src/components/kit-console/summary-table.tsx` |
| List of records | `src/resource-table.tsx` | `apps/oversight/oversight/src/components/kit-console/resource-table.tsx` |
| Date and time words, the format locale (`formatTime`, `formatTimeRange`, `setFormatLocale`; ACA-2653) | `src/core/datetime.ts` (own subpath `@academorix/console-kit/datetime`) | `apps/academorix/console/src/components/dashboard/datetime.ts` (now a re-export) |
| Personal number style (`numberLocaleFor`, `numberExample`, `plainNumber`) | `src/core/number-format.ts` (own subpath `/number-format`) | `apps/academorix/console/src/functions/number-format.function.ts` (now a re-export) |
| The record crumb store and `usePageCrumb` | `src/core/page-crumb.ts` (own subpath `/page-crumb`) | `apps/academorix/console/src/components/platform/shell/page-crumb.ts` (now a re-export) |
| The region English dates and numbers follow (`formatRegion`, `deviceLanguages`; ACA-2653 R2) | `src/core/format-region.ts` (own subpath `/format-region`) | `apps/academorix/console/src/functions/format-region.ts` (now a re-export) |
| `usePersistentFlag`, a boolean remembered in localStorage | `src/core/use-persistent-flag.ts` (own subpath `/use-persistent-flag`) | inside `apps/academorix/console/src/components/dashboard/layout/page-shell.tsx` |
| `ToolbarToggle`, a switch and its label on one line (own subpath `@academorix/console-kit/toolbar-toggle`, so a node test importing the root never loads a `.tsx`) | `src/core/toolbar-toggle.tsx` | `apps/academorix/console/src/components/platform/toolbar-toggle.tsx` (now a re-export) |

All 17 Oversight kit-console copies have moved; `apps/oversight/oversight/src/components/kit-console/`
is gone. The console's own inline help, page shell, sub-page header, resource table, summary
table, filter bar, column customizer, table memory and error state are richer than the parts
above (Refine, saved views, column drag) and still draw themselves.

## PII

None. The list order holds record ids in memory only, for the life of the page. The table memory
keeps a table's page size and hidden column ids in the browser's localStorage (layout only, never
row data). Nothing is sent. The parts draw what the caller hands them and keep nothing else.
