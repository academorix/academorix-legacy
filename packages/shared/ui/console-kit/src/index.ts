/*
 * @academorix/console-kit: the product-neutral console parts (apps/academorix/help/src/internal/standards/ui.md §2). One part per
 * file; the apps import from here, and the console keeps a re-export at each part's old path.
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
