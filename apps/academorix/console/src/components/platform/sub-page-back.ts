/*
 * Where the sub-page back arrow goes (apps/academorix/docs/src/internal/standards/ui.md, "Sub-pages: the back header"): the
 * kit's `hasInAppPrevious` (packages/platform/console-kit, ACA-1292), kept at this path for the
 * console's sub-page header and its tests. `idx > 0` in `history.state` means the previous entry
 * is a console page; anything else (a new tab, a link from email) goes to the fallback.
 */
export { hasInAppPrevious } from "@academorix/console-kit";
