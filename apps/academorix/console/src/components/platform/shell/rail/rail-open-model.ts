/*
 * Which side-list groups are open (ui.md L15): moved to `@academorix/web-ui/rail` (ACA-2653 R2) so the Venue app
 * remembers its own groups with the same rules. The console keeps this path.
 */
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
} from "@academorix/web-ui/rail/rail-open-model";
