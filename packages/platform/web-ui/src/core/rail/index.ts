/*
 * @academorix/web-ui/rail: the primitives of the rail that the console and the product apps on a path (Venue,
 * ADR 0079) both draw: the count chip and pip, the pin action of a page row, the icon tooltip, and the pure
 * models of which groups are open and when the folded rail's flyout closes. The rail's own data (its pages,
 * roles, modules, counts) stays in each app.
 */
export { countText, type CountLook, type CountWord, type RailCount } from "./rail-count";
export {
  accordionOpen,
  fromKeys,
  INDEX_AFTER,
  listing,
  loadOpen,
  OPEN_STORAGE_KEY,
  openHolder,
  saveOpen,
  SETTINGS_OPEN_STORAGE_KEY,
  toggleOpen,
  type KeyValueStore,
} from "./rail-open-model";
export {
  closeFlyout,
  flyoutStart,
  pressFlyout,
  shownFlyout,
  syncFlyout,
  type FlyoutState,
} from "./rail-flyout-model";
export { Chip, PinAction, RailPip } from "./rail-parts";
export { RailTip } from "./rail-tip";
