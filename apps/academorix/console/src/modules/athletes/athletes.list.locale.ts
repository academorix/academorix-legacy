/**
 * The console athletes list's locale namespace (ACA-2678 words, moved by ACA-3990; ADR 0084 sections 2
 * and 10.1, ACA-3070).
 *
 * The athletes list's "Next session" column and its "N days late" fee chip (NextSessionCell,
 * LateFeeChip, LateFeeCell). ACA-2678 put the English words in the flat catalogue only, so the
 * Arabic and Russian catalogue checks went red; they live here now, in
 * `apps/academorix/console/assets/lang/<locale>/athletes.list.json` (English first-hand, the other
 * fourteen catalogues machine-drafted for a native read). Code reads them by their dotted keys under
 * `movedFrom`, as the console's catalogue loader (`src/build/catalog-modules.plugin.ts`) adds them
 * back.
 */
import { defineLocaleNamespace } from "@academorix/api";

/** The `athletes.list` namespace: the console athletes list's words, console and desktop app. */
export const athletesListLocale = defineLocaleNamespace({
  id: "athletes.list",
  surfaces: ["console", "desktop"],
  visibility: "module",
  legal: [],
  movedFrom: "console.athletes.list",
});
