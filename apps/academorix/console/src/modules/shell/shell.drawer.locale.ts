/**
 * The console drawer shell's words' locale namespace (ACA-3773, boards DrawerSystem and Drawers on
 * the signin canvas; ADR 0084 sections 2 and 10.1).
 *
 * The head's width menu (Narrow, Standard, Wide, Full screen), "Draft saved 10:14" beside a drafted
 * flow's title, "Save as draft" in its foot and "Open as a page" for a record peek or the third
 * layer. Words in `apps/academorix/console/assets/lang/<locale>/shell.drawer.json` (English and
 * Arabic first-hand, the other thirteen catalogues machine-drafted for a native read); they never
 * lived in the flat catalogue. Code reads them by their dotted keys under `movedFrom`, as the
 * console's catalogue loader (`src/build/catalog-modules.plugin.ts`) adds them back.
 */
import { defineLocaleNamespace } from "@academorix/api";

/** The `shell.drawer` namespace: the console drawers' own head and foot words, console and desktop app. */
export const shellDrawerLocale = defineLocaleNamespace({
  id: "shell.drawer",
  surfaces: ["console", "desktop"],
  visibility: "module",
  legal: [],
  movedFrom: "console.drawer.shell",
});
