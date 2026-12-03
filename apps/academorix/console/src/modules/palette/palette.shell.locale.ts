/**
 * The command center's shell words (ACA-3906; ADR 0084 sections 2 and 10.1, ACA-3070).
 *
 * The palette's "Newest first" beside Recent, its foot line (how many pages and records Recent keeps
 * and that sign-out clears them) and the "On this page · <page>" heading over the open page's
 * commands (command-center.tsx). The flat catalogue is frozen, so they live here, in
 * `apps/academorix/console/assets/lang/<locale>/palette.shell.json` (English first-hand, the other
 * fourteen catalogues machine-drafted for a native read). Code reads them by their dotted keys under
 * `movedFrom`, as the console's catalogue loader (`src/build/catalog-modules.plugin.ts`) adds them
 * back.
 */
import { defineLocaleNamespace } from "@academorix/api";

/** The `palette.shell` namespace: the command center's shell words, console and desktop app. */
export const paletteShellLocale = defineLocaleNamespace({
  id: "palette.shell",
  surfaces: ["console", "desktop"],
  visibility: "module",
  legal: [],
  movedFrom: "console.palette.shell",
});
