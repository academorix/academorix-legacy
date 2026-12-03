/**
 * The console safety map's locale namespace (ADR 0084 sections 2 and 10.1, ACA-3070, ACA-3192).
 *
 * Words the safety pages share (boards SafetyMapP1 / SafetyMapP2): the one restricted state a person
 * off the DSL rota reads on every safeguarding surface, and the AlertDialog that reveals hidden audit
 * values with a reason. They live in `apps/academorix/console/assets/lang/<locale>/care.safety.json`,
 * never in the shared flat catalogue. Until the console wave reads typed `<namespace>::<path>` keys,
 * code names each word under the `console.care.safetyMap` prefix: the console's catalogue loader
 * (`src/build/catalog-modules.plugin.ts`) and the i18n check put the namespace back under `movedFrom`.
 * The older safety words stay under `console.care.safety.*` in the flat catalogue until the console
 * wave moves them.
 */
import { defineLocaleNamespace } from "@academorix/api";

/** The `care.safety` namespace: the console safety map's shared words, loaded by the console and the desktop app. */
export const careSafetyLocale = defineLocaleNamespace({
  id: "care.safety",
  surfaces: ["console", "desktop"],
  visibility: "module",
  legal: [],
  movedFrom: "console.care.safetyMap",
});
