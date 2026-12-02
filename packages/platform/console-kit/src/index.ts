/*
 * @academorix/console-kit: the product-neutral console parts (apps/academorix/docs/src/internal/standards/ui.md §2). One part per
 * file; the apps import from here, and the console keeps a re-export or a thin wrapper at each
 * part's old path. The parts speak through `ConsoleKitProvider`, which each app mounts once.
 */
export {
  pagerPosition,
  publishListOrder,
  readListOrder,
  sameOrder,
  subscribeListOrders,
  swapPathId,
  withdrawListOrder,
  type PagerPosition,
} from "./core/record-order";
export { useIsDesktopTable, useMediaQuery } from "./core/react/use-media-query";
export { PHONE_QUERY, usePhone } from "./core/react/use-phone";
export {
  AUTO_LOAD_PAGES,
  footState,
  inServerOrder,
  listKeyOf,
  selectionNote,
  shouldAutoLoad,
  skeletonRows,
  snapshotOf,
  type FootState,
  type ListSnapshot,
  type PageOf,
} from "./core/cursor-list";
export {
  DEFAULT_PAGE_SIZE,
  memoryKey,
  PAGE_SIZES,
  readMemory,
  sanitizeMemory,
  writeMemory,
  type PageSize,
  type TableMemory,
} from "./core/table-memory";
export { useTableMemory } from "./core/react/use-table-memory";
export {
  useCursorListView,
  useCursorPageSize,
  type CursorPaging,
  type CursorQueryState,
  type CursorResource,
  type InfiniteListQuery,
} from "./core/react/use-cursor-list";
export { ConsoleKitProvider, requireKitText, useKitText, type ConsoleKitText } from "./kit-text";
export {
  DEFAULT_KIT_SETTINGS,
  requireKitParts,
  useKitParts,
  useKitSettings,
  type ConsoleKitParts,
  type ConsoleKitSettings,
  type KitDensity,
  type KitErrorStateProps,
  type KitPickerOption,
  type KitPickerProps,
  type KitSheetProps,
} from "./kit-parts";
export { IconButton } from "./icon-button";
export { EmptyState } from "./empty-state";
export {
  ATTENTION_LOOK,
  AttentionChip,
  DIMENSION_STYLE,
  ELIGIBILITY_LOOK,
  EligibilityChip,
  LIFECYCLE_LOOK,
  LifecycleChip,
  StatusChip,
  type Attention,
  type Eligibility,
  type Lifecycle,
  type StatusDimension,
  type StatusGlyph,
  type StatusLook,
  type StatusTone,
} from "./status-chip";
export {
  hasHelp,
  InlineHelp,
  LabelWithHelp,
  LockedReason,
  type InlineHelpContent,
} from "./inline-help";
export { PageHeader, PageShell, type PageShellVariant } from "./page-header";
export { hasInAppPrevious, SubPageHeader } from "./sub-page-header";
export {
  isTypingTarget,
  PAGER_KEYS,
  RecordPager,
  RecordPagerControl,
  usePublishListOrder,
  useRecordPager,
  type RecordPagerSpec,
  type RecordPagerState,
} from "./record-pager";
export { CardRow } from "./card-row";
export { MenuButton } from "./menu-button";
export {
  ErrorNote,
  type ErrorAction,
  type ErrorCategory,
  type ErrorStateView,
  type ErrorStateWait,
} from "./error-state";
export { ALL, Filters, type FilterOption, type ResourceFilter } from "./filters";
export { ColumnCustomizer, type CustomizableColumn } from "./column-customizer";
export { LoadMoreFoot, PageSizePicker } from "./load-more-foot";
export { SummaryTable, TABLE_GIVES, type SummaryColumn, type SummaryTotal } from "./summary-table";
export {
  ResourceTable,
  type Direction,
  type ResourceColumn,
  type ResourceTableProps,
  type RowAction,
  type SortState,
} from "./resource-table";
export { crumbLabel, createCrumbStore, useCurrentPageCrumb, usePageCrumb } from "./core/page-crumb";
export * from "./core/datetime";
export * from "./core/number-format";
export { usePersistentFlag } from "./core/use-persistent-flag";
