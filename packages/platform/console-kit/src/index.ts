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
export { ConsoleKitProvider, requireKitText, useKitText, type ConsoleKitText } from "./kit-text";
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
