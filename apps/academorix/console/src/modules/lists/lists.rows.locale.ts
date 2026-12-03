/**
 * The console list kit's row words' locale namespace (ACA-3863; ADR 0084 sections 2 and 10.1, ACA-3070).
 *
 * Boards ListRows, LightListRows, ListAnatomy and ListLayouts (canvas console-direction): the list's
 * More menu with "Print this list", the inline "Saved · Undo" state of a row changed in place, the
 * scale and colour pickers of an in-place cell, the faded archived row's "Archived", and the board's
 * "Moved · Undo" toast (`components/dashboard/crud/*`, the athletes list). Words in
 * `apps/academorix/console/assets/lang/<locale>/lists.rows.json` (English and Arabic first-hand, the
 * other thirteen catalogues drafted for a native read); they never lived in the flat catalogue. Code
 * reads them by their dotted keys under `movedFrom`, as the console's catalogue loader
 * (`src/build/catalog-modules.plugin.ts`) adds them back.
 */
import { defineLocaleNamespace } from "@academorix/api";

/** The `lists.rows` namespace: the list kit's row words, console and desktop app. */
export const listsRowsLocale = defineLocaleNamespace({
  id: "lists.rows",
  surfaces: ["console", "desktop"],
  visibility: "module",
  legal: [],
  movedFrom: "console.lists.rows",
});
