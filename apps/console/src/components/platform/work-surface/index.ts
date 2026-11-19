/*
 * The work-surface kit (owner rule of 16 Nov 2026, W1 to W12): see README.md.
 *   use-work-rail / work-rail   the rail folded on a work surface, opened over the content, pinned
 *   top-bar-slots               the declared breadcrumb and the views in the console top bar
 *   toolbar                     the one 48 px toolbar, the Filter menu, the More menu, panel head
 *   docked-panel / panel-model  the two docked panels, their widths and the 640 px canvas rule
 *   filter-model                "checked filters add up"
 * The page declares itself with `useWorkSurface()` from `@/components/dashboard/layout`.
 */
export { useWorkSurface } from "@/components/dashboard/layout/shell-layout";
export {
  DockedPanel,
  PANEL_STORAGE_KEY,
  useElementWidth,
  useEscapeClears,
  usePanel,
  useWorkSurfacePanels,
  type DockedPanelProps,
} from "./docked-panel";
export { activeFilterCount, filterByAny } from "./filter-model";
export {
  bothFit,
  CANVAS_MIN,
  clampWidth,
  DOCK_MIN_VIEWPORT,
  maxFor,
  PANEL_MS,
  PANEL_WIDTH,
  shownPanels,
  type PanelSide,
} from "./panel-model";
export {
  PanelHead,
  PanelToggle,
  ToolbarFilter,
  ToolbarMore,
  ToolbarPicker,
  WorkSurfaceToolbar,
  type FilterOption,
  type MoreItem,
  type PickerOption,
  type ToolbarToggle,
  type WorkSurfaceToolbarProps,
} from "./toolbar";
export {
  TopBarSlots,
  useTopBarSlots,
  WorkSurfaceBreadcrumb,
  type TopBarSlotsDeclaration,
} from "./top-bar-slots";
export {
  getWorkRailPinned,
  onWorkRailPinned,
  requestWorkRailPin,
  useWorkRail,
  WorkRailOverlay,
  type WorkRail,
} from "./work-rail";
