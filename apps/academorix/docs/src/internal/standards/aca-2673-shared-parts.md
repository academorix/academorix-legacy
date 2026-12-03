# ACA-2673: shared parts for the Website editor app, and the rounds

- Date: 2026-12-03 (W1)
- Issue: ACA-2673 (High). Decision: [ADR 0079](../adr/0079-product-apps-own-a-path-on-the-academy-host.md), its
  amendment of 2026-11-28 ("every product app owns a path prefix"). Look and shell:
  [ui.md 5k](../standards/ui.md#5k-product-apps-on-a-path). The pattern it follows: [the Venue list](aca-2653-shared-parts.md).
- Base read: `b359bbe4c6` (development, 3 Dec). Every path below is under `apps/academorix/console/src/` unless it
  starts with `packages/` or `apps/`.

The Website editor leaves the console for `apps/academorix/website-editor` (`@academorix/website-editor`; the ADR's
`apps/website-editor` reads `apps/academorix/website-editor` on the ADR 0072 layout, as Venue's did). Its views are
`components/website/`: **127 files, 35,465 lines**. They import about fifty console symbols from 46 console modules.
Each one is shared, moved or replaced **before** the views move (W3): moved, never copied (ADR 0079 decision 7,
ui.md 5k). Neither app imports the other.

## The rounds (CTO, 2 Dec: one landable round at a time)

| Round | What | Lands when |
| --- | --- | --- |
| W0 | ADR 0079 amendment and ui.md 5k for every product app (done: `4bcf89cff5`, train 22d) | landed |
| W1 | This list, then the shared extraction of §1, one part per commit, the console keeping a re-export at each old path | now; W1a in this branch, W1b to W1d next |
| W2 | The app shell at `/website` (Venue's R2): Bootstrap Config, session read, lock gate, tenancy, rail, top bar, the `website` catalogue part, states, `PRODUCT_LOCAL_STORES.website`, the realtime client from `@academorix/api/http` | after W1 |
| W3 | The views move (`git mv`) and the console cut-over: the `website` row in `PRODUCT_APPS` (`functions/product-apps.function.ts`), the `/website/*` stub, `/teams/website` → `/website/teams`, the guard row (`build/product-guards.ts`), the "Open Website editor →" and "Open Website widgets →" entries, the pagehide preview end | after W2 |
| W4 | Deploy wiring: the `academorix-website-editor` Worker, the `WEBSITE_EDITOR` binding, `deploy-frontends.sh` target `website-editor` before the console (gate files: the `.github` part lands on the owner's own words) | after W3 |
| W5a | Parity pass against the `sites-canvas` boards and the measured totals (console about 274 KiB less after ACA-2643 cut 4) | after W4 on staging |
| W5b | Staging sign-off; production 19 Dec 2026 through the GitHub Environment approval | after W5a |

The `website` row in `PRODUCT_APPS` must not land before W3: while the console still serves `/website/*` itself, the
row would turn every editor address into the stub of an app that is not deployed.

## How a part moves (W1)

The same rules as Venue's R1:

- One part (with its private helpers) per commit. The behaviour stays the console's. The console keeps a one-line
  re-export at the old path, so console call sites do not change in W1.
- Target by rule: `@academorix/console-kit` (`packages/platform/console-kit`) for product-neutral parts (no router,
  no `@academorix/api` or `@academorix/domain`, no product words); `@academorix/web-ui`
  (`packages/platform/web-ui`) for Academorix parts (a router, the API error shape and the brand are allowed; never
  `@stackra/ui`).
- A part reads its words through the one typed translator of `@academorix/web-ui` (`src/core/i18n.ts`), never the
  console's `components/i18n/i18n`. A moved part keeps reading its `console.*` keys from the catalogue the app loads
  (W2's provider loads the `website` part and those namespaces), as Venue's did.
- No new package dependency in W1 unless the row says so: a part that needs one (`react-aria`,
  `@internationalized/date`, `@dnd-kit/*`) moves in the round that changes the manifest and the lockfile together.
- Tests move with the code into the package's `__tests__/` (ADR 0072). The package's AGENTS table gains a row per
  part.

## 1. What the Website editor views import from the console

Measured by an import scan of `components/website/` (`from "@/…"`). "Shared" means the console path is already a
re-export of a package (Venue's R1 and R2), so the app imports the package and nothing moves.

### 1a. Shared already (the app imports the package)

| Symbols | Console path (a re-export) | Package entry |
| --- | --- | --- |
| `useT`, `useI18n` (82 imports, with `useTn`) | `components/i18n/i18n` | `@academorix/web-ui` `src/core/i18n.ts` for the shared parts; `useTn` (three imports) and the provider are the app's own (W2), like `apps/academorix/venue/src/components/i18n/` |
| `Notice`, `notify`, `errorSentence` | `components/platform` (`notice.tsx`, `notify.ts`) | `@academorix/web-ui/feedback` |
| `ErrorState`, `EmptyState`, `Pictogram` | `components/platform`, `dashboard/pictogram` | `@academorix/web-ui/states` |
| `AiAction`, `AiMark`, `AiThinking` | `components/platform` | `@academorix/web-ui/ai` |
| `MetricKpi`, `SelectedMark` | `dashboard/analytics/metric-kpi`, `platform/selected-mark` | `@academorix/web-ui/kpi` |
| `ConfirmDialog` | `dashboard/crud/confirm-dialog` | `@academorix/web-ui/overlays` (the confirm key comes in as a prop) |
| `useUrlView` | `dashboard/layout/view-segment` | `@academorix/web-ui/segment` |
| `EnumCombobox` | `dashboard/pickers` | `@academorix/web-ui/pickers` |
| `CodeField` | `platform/code-field` | `@academorix/web-ui/code-field` |
| `useLatest` | `hooks/use-latest` | `@academorix/web-ui/use-latest` |
| `useMediaQuery` | `dashboard/crud/use-media-query` | `@academorix/console-kit` |
| `formatDate`, `formatDateTime`, `formatTime`, `formatInZone` (from `dashboard/datetime`) | `dashboard/datetime` | `@academorix/console-kit/datetime` |
| `usePersistentFlag` | `dashboard/layout` | `@academorix/console-kit/use-persistent-flag` |
| `StatusChip`, `StatusTone` | `components/platform` (`status.tsx`) | `@academorix/console-kit` (the Website editor uses no lifecycle, eligibility or attention chip) |
| `PresenceLiveRegion`, `PresenceAvatars`, `participantColour` (thin wrappers) | `dashboard/presence/` | over `@academorix/collaboration`: W1d decides whether the two wrappers move to `@academorix/web-ui` or the app uses the package directly |

### 1b. W1a: moved in this branch

| # | Symbols | Was | Now |
| --- | --- | --- | --- |
| 1 | `ArrowLink` (route, `to`), `ArrowButton` (13 imports) | `platform/arrow-link.tsx` | `@academorix/web-ui/links` (`src/core/links/arrow-link.tsx`) |
| 2 | `ExternalLink`, `ExternalMark` (6), and the console barrel's `ArrowLink` that takes link props | `platform/external-link.tsx` | `@academorix/web-ui/links` and `@academorix/web-ui/external-link` (`src/core/links/external-link.tsx`); keys `console.parts.external.*` |
| 3 | `FillMeter` | `platform/fill-meter.tsx` | `@academorix/web-ui/controls` (`src/core/controls/fill-meter.tsx`) |
| 4 | `SummaryTable`, `SummaryColumn`, `SummaryTotal` | `platform/summary-table.tsx` | `@academorix/web-ui/controls` (`src/core/controls/summary-table.tsx`); `useMediaQuery` from `@academorix/console-kit` |

### 1c. W1b to W1d: still to move

| # | Symbols | Console path (lines) | Target | Coupling to cut | Round |
| --- | --- | --- | --- | --- | --- |
| 5 | `Pressable`, `usePressableState` (9) | `platform/pressable.tsx` (97) | `@academorix/web-ui` | needs `react-aria`, `react-aria-components` in web-ui's manifest (lockfile in the same commit) | W1b |
| 6 | `ClockField`, `DayField` | `platform/clock-field.tsx` (66, `clock-field-model`, `preferences`), `day-field.tsx` (102) | `@academorix/web-ui` | `@internationalized/date` in the manifest; the clock field reads the person's 12/24 h preference: it becomes a prop, the console wrapper passes it | W1b |
| 7 | `ChoiceCards`, `ModePreview` | `platform/choice-cards.tsx` (400, `choice-previews-model`) | `@academorix/web-ui` | none beyond the model, which moves with it | W1b |
| 8 | `SuccessState` | `platform/success-state.tsx` (178) | `@academorix/web-ui/states` | `lazy-kpi-strip` and `preferences`: the strip is already `@academorix/web-ui/kpi`; the preference becomes a prop | W1b |
| 9 | `AiNotForRole` | `platform/ai-not-for-role.tsx` (28) | `@academorix/web-ui/ai` | `scripts/__tests__/home-children-render.test.mjs` renders it under node: the test switches to the package with it | W1b |
| 10 | `ContextMenu`, `ContextMenuAction` | `platform/context-menu.tsx` (212: `shortcut-kbd`, `responsive-menu`, `shell/phone-sheet`, `command-center/registry`) | `@academorix/web-ui/overlays` | the key cap comes in as a node, as `ConfirmDialog`'s does; the phone sheet is shared already | W1c |
| 11 | `useShortcut`, `SHORTCUTS`, `ariaKeyShortcuts`, `ShortcutTip`, `useEscapeClears` | `platform/command-center/use-shortcut.ts` (55), `shortcuts.ts` (282), `shortcut-tip.tsx` (47) | `@academorix/console-kit` (the registry is data, product-neutral) | the console's command centre keeps its registry and palette; the app registers the editor's own keys | W1c |
| 12 | `ErrorNote`, `PageHeader` | `dashboard/ui.tsx` (265, many parts) | `@academorix/web-ui` | split the two parts out of `ui.tsx`; the rest stays | W1c |
| 13 | Drawer layer: `OverlaySheet`, `OverlaySize`, `RouteDrawer`, `useOverlayLayer`, `useRouteOverlay` (14 imports) | `dashboard/drawer/` (`overlay-sheet`, `route-overlay`, `layer`, `sizes`, `transition-gate`, `stacked*`) | `@academorix/web-ui/overlays` | **The largest coupling.** The layer stack, its escape model and the stacked context move together; the console's record pager, progress tabs and resource drawer stay | W1c |
| 14 | Work surface: `DockedPanel`, `DOCK_MIN_VIEWPORT`, `PanelHead`, `useWorkSurface`, `useWorkSurfacePanels`, `WorkSurfaceBreadcrumb`, `WorkSurfaceToolbar`, `ToolbarPicker`, `FilterOption`, `getWorkRailPinned`, `onWorkRailPinned`, `requestWorkRailPin`, `useTopBarSlots`, `WorkSurfaceOptions` | `platform/work-surface/` (`docked-panel`, `toolbar`, `filter-model`, `panel-model`, `top-bar-slots`, `work-rail`), `platform/shell/work-surface.tsx` (281) | `@academorix/web-ui` (`src/core/work-surface/`) | the shell's top-bar slots are the console shell's context: the app's shell (W2) provides the same context from the shared provider | W1c |
| 15 | `RichTextEditor` and its types | `platform/rich-text/` (8 files) | `@academorix/web-ui` (`src/core/rich-text/`) | the platform editor (ui.md 5g.6), no tiptap; the console's other forms keep importing it | W1d |
| 16 | `FileDropzone` | `platform/files/file-dropzone.tsx` (828: API, domain) | `@academorix/web-ui` | uploads through `@academorix/api/react` only | W1d |
| 17 | `BrandIconSlot`, `BrandLogoSlots` | `platform/brand-logo-slots.tsx` (423: API) | `@academorix/web-ui` | none beyond the API hooks | W1d |
| 18 | Branding samples: `Crest`, `Frame`, `frameVars`, `PreviewMode`, `ColorControl`, `controlOf`, `FindingList`, `toWire`, `EmailSample`, `CoachSample`, `ParentSample`, `useSampleWords` | `dashboard/settings/branding-editor/` (`preview-frame` 152, `controls` 234, `email-sample` 86, `phone-samples` 147, `sample-words` 42) | `@academorix/web-ui` (`src/core/branding/`) | the console's Branding page keeps using them; `@academorix/theming` is already a dependency of both | W1d |
| 19 | `StaffAvatar`, `RoleAvatar` | `dashboard/staff-avatar.tsx` (84), `role-avatar.tsx` (320: brand avatars, sport patterns, tenancy) | `@academorix/web-ui` | `@academorix/tenancy` in web-ui's manifest | W1d |
| 20 | `formatBps`, `formatShortDate`, `formatNumber` and the money date words | `dashboard/format.ts` (77, domain) | `@academorix/web-ui` (the money digits need `@academorix/domain`) or console-kit for the plain ones | split money from plain | W1b |
| 21 | Flow draft storage: `browserDraftStorage`, `draftOwner`, `draftStorageKey`, `readDraft`, `writeDraft` | `dashboard/flows/flow-draft.ts` (195, no imports) | `@academorix/console-kit` | `scripts/__tests__/flow-draft.test.mjs` imports it by path: it moves to the kit's vitest with it | W1b |
| 22 | `minorToInput`, `parseMinor`, `usePriceText` | `functions/money-input.function.ts` (48), `price.function.ts` (21) | `@academorix/domain` (pure) and `@academorix/web-ui` (the hook) | none | W1b |
| 23 | `useCanOpen` | `functions/access.function.ts` (89: API, iam, tenancy) | `@academorix/iam` next to `consoleCan` (R2) | the console's area map stays the console's | W1d |
| 24 | `credentialSearch`, `reportPasskeyFailure`, `identity` | `functions/link-credentials.ts` (207), `passkey-failure.ts` (30), `identity.function.ts` (27) | `@academorix/identity` | used by the connect page only (§2): moves only if the connect page leaves, which it does not | not moved |
| 25 | `THEME_DEFS`, `useTheme` | `functions/theme-defs.function.ts` (22), `components/theme/theme.tsx` (320) | replaced | the app applies the stored pre-paint theme the console writes on this origin, as Venue does; the theme previews read `THEME_DEFS` from `@academorix/brand/theme-definitions` directly | W2 |
| 26 | `useConsoleSession` | `components/console-session/console-session.tsx` (725) | replaced | the app's own session read, like `apps/academorix/venue/src/components/session/venue-session.tsx` | W2 |

## 2. What stays in the console (ADR 0079 amendment, point 4)

- The connect approval page (`/connect/:platform`, `components/website/widgets/connect-page.tsx`) and what it needs
  (row 24): the plugin contract fixes it on the console host and in the sign-in round trip. It moves out of
  `components/website/` into the console's own folder in W3, so the guard can forbid the folder.
- The website chip on the dashboard, `components/dashboard/settings/website-link.tsx` and
  `components/profile/website-presence.tsx`: console parts that read website settings, not the editor.
- The `/teams/website` redirect and the `/website/*` stub (W3).

## 3. Browser data (W2)

The editor's `localStorage` keys are `academorix.website.editor.panel`, `academorix.website.editor.panel.unsent`,
`academorix.widgets.preview` and `academorix.widgets.narrow`; no IndexedDB. `PRODUCT_LOCAL_STORES`
(`packages/academorix/domain/src/core/site/product-local-stores.ts`) holds one IndexedDB store and one key prefix per
product, so the `website` row needs the shape to allow a list of exact keys and no database. That change and the
row land in W2 with the app's boot purge, so the console's sign-out clears them by name from then on.

## 4. Package dependency changes, by round

- **W1a:** none. `@academorix/web-ui` gains the entries `./links`, `./external-link` and `./controls`.
- **W1b:** `@academorix/web-ui` gains `react-aria`, `react-aria-components`, `@internationalized/date` (catalog
  versions the console already uses); the lockfile changes for the web-ui importer only.
- **W1d:** `@academorix/web-ui` gains `@academorix/tenancy` and `@academorix/theming`.
- **W2:** the new importer `apps/academorix/website-editor`.
- **W3:** the guard row's dependencies (`@tiptap/*`, `prosemirror-*`, `@academorix/website-editor`) are absent from the
  console's manifest; the eight `@tiptap/*` entries it lists today go once nothing in `src/` imports them.
