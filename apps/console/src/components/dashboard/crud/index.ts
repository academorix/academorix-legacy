/*
 * Tables, lists, forms and record detail: the console's CRUD primitives (ADR 0010, amendment 2026-11-26).
 * This file is the folder's public surface: a screen imports `../crud`, never a file inside the folder.
 */
export { BulkActionBar } from "./bulk-action-bar";
export { ConfirmDialog } from "./confirm-dialog";
export { downloadCsv, toCsv, withDisplayIdColumn } from "./csv";
export { ModuleChip, ResourcePageHeader } from "./page-header";
export { ResourceDetail, type DetailSection } from "./resource-detail";
export { Field, ResourceForm, sameValue, validateField } from "./resource-form";
export { ResourceTable, type ResourceTableProps } from "./resource-table";
export { SavedViewsMenu, type ViewOption } from "./saved-views-menu";
export { ShortcutButton } from "./shortcut-button";
export { FilterBar } from "./filter-bar";
export { bulkConfirm, runBulk, type BulkOutcome } from "./run-bulk";
export type * from "./types";
export { useIsDesktopTable, useMediaQuery } from "./use-media-query";
export {
  errorMessage,
  runWithToast,
  useResource,
  type Resource,
  type ResourceHandlers,
  type ResourceOptions,
  type ResourceQuery,
} from "./use-resource";
export { visibleRowActions } from "./row-actions-visibility";
export { GroupHeading } from "./group-heading";
export { GroupMenu, LayoutControl, SortMenu } from "./list-controls";
export {
  ALL_VIEW,
  footerCounts,
  groupRows,
  isChanged,
  orderRowActions,
  quickActions,
  type ListLayout,
} from "./list-model";
export { ROW_QUICK_REVEAL, RowQuick } from "./row-quick";
export { readListAddress, useListAddress, type ListAddress } from "./use-list-address";
export { useListKeys } from "./use-list-keys";
export { ViewTabs, type ViewTab } from "./view-tabs";
export { BoardView } from "./board-view";
export { CalendarView } from "./calendar-view";
export { EditableCell } from "./editable-cell";
export {
  boardColumns,
  boardIsReadOnly,
  editOutcome,
  isFreeCost,
  offeredLayouts,
  placeByDate,
  planBoardMove,
  resolveLayout,
  sanitizeLayoutPref,
  splitName,
  type FreeCost,
} from "./list-layouts";
export { readLayoutPref, writeLayoutPref } from "./table-memory";
export {
  deleteView,
  readMemory,
  saveView,
  setMemoryScope,
  viewFromState,
  writeMemory,
} from "./table-memory";
export type { TableView } from "./table-memory";
export { DecisionDialog } from "./decision-dialog";
export { recordRouteGate } from "./record-route";
export { useParamPatch, useSheetTarget } from "./use-sheet-target";
