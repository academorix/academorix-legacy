/**
 * The console's suspended-academy words' locale namespace (ACA-3186, board SafetyAlwaysSuspended on
 * the care canvas; ADR 0084 sections 2 and 10.1).
 *
 * The suspended banner and its way out, the suspended home (what stays open for child safety, what
 * is paused, why and who can help), the paused page, the closed safety settings and the inbox
 * notice. Words in `apps/academorix/console/assets/lang/<locale>/care.suspended.json` (English and
 * Arabic first-hand, the other thirteen catalogues machine-drafted for a native read); they never
 * lived in the flat catalogue. Code reads them by their dotted keys under `movedFrom`, as the
 * console's catalogue loader (`src/build/catalog-modules.plugin.ts`) adds them back.
 */
import { defineLocaleNamespace } from "@academorix/api";

/** The `care.suspended` namespace: what a suspended academy's console says, console and desktop app. */
export const careSuspendedLocale = defineLocaleNamespace({
  id: "care.suspended",
  surfaces: ["console", "desktop"],
  visibility: "module",
  legal: [],
  movedFrom: "console.care.suspended",
});
