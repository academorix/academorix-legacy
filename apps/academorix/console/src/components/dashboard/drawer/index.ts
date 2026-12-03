/*
 * The console's overlay system — see apps/academorix/docs/src/internal/standards/console-conventions.md "Console overlays" for when to use which.
 *
 *   RouteFocusSheet   full-screen, route-bound: stepped creates (CreateFlow `focus`)
 *   RouteDrawer       right drawer, route-bound: edit forms, record detail (sm/md/lg/xl)
 *   StackedDrawer     over the current overlay, by id: sub-records, "Add guardian"
 *   StackedFocusSheet full-screen over the current overlay
 *   OverlaySheet      the primitive (controlled) — for page-local drawers
 *   ResourceDrawer    header / scrolling body / sticky permission-aware footer; the head's width
 *                     menu, "Draft saved", "Open as a page"; the foot's "Save as draft"; ⌘↵ / ⌘[
 *   RouteOverlayForm / OverlayForm   unsaved-changes guard (+ useBlocker on routes)
 *   useLeaveGuard     the same "Discard unsaved changes?" prompt for a full-page editor
 *                     outside any overlay
 *   ProgressTabs      per-step status tabs for stepped creates
 */
export {
  useDiscardSpec,
  useOptionalOverlayLayer,
  useOverlayLayer,
  type OverlayLayer,
} from "./layer";
export { useLeaveGuard, type LeaveGuard } from "./leave-guard";
export { OverlayForm, RouteOverlayForm } from "./overlay-form";
export { OverlaySheet, type OverlaySheetProps } from "./overlay-sheet";
export { ProgressTabs, type ProgressStatus, type ProgressStep } from "./progress-tabs";
export {
  DrawerFacts,
  DrawerSection,
  ResourceDrawer,
  type DrawerAccess,
  type DrawerAction,
  type DrawerSaveDraft,
} from "./resource-drawer";
export { DraftSavedNote, DrawerWidthMenu, OpenAsPageButton } from "./drawer-head";
export {
  RouteDrawer,
  RouteFocusSheet,
  useOptionalRouteOverlay,
  useRouteOverlay,
} from "./route-overlay";
export { OVERLAY_WIDTH, useOverlayPlacement, type OverlaySize } from "./sizes";
export { DrawerStack, StackedDrawer, StackedFocusSheet } from "./stacked";
export {
  StackedOverlayProvider,
  useOptionalStackedOverlay,
  useStackedOverlay,
} from "./stacked-context";
export { whenOverlaysIdle } from "./transition-gate";
export {
  RecordPager,
  RecordPagerControl,
  usePublishListOrder,
  useRecordPager,
  useRouteRecordMove,
  type RecordPagerSpec,
  type RecordPagerState,
} from "./record-pager";
export { useDrawerStep } from "./use-drawer-step";
export {
  pageHref,
  type DrawerWidthChoice,
  type RecordsOpenIn,
  type RouteLayout,
} from "./drawer-model";
export { PHONE_QUERY } from "./drawer-model";
