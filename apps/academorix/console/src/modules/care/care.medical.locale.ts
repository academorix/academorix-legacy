/**
 * The console medical page's locale namespace (ADR 0084 sections 2 and 10.1, ACA-3070, ACA-3465).
 *
 * Words for opening a child's medical profile on /health/medical as medical staff (the reason to open,
 * the "This open is logged ..." notice), the profile drawer's tabs, the immunisations table, the
 * "Medical staff only" marks and the "Not kept on this device" footer live in
 * `apps/academorix/console/assets/lang/<locale>/care.medical.json`, never in the shared flat catalogue.
 * The five reason words themselves are the session card reason step's (`medical.reason`, keys
 * `console.medicalReason.reasons.*`): one source for both steps.
 * Until the console wave reads typed `<namespace>::<path>` keys, code names each word under the
 * `console.care.medicalAccess` prefix: the console's catalogue loader (`src/build/catalog-modules.plugin.ts`)
 * and the i18n check put the namespace back under `movedFrom`. The older medical page words stay under
 * `console.care.care.medical.*` in the flat catalogue until the console wave moves them.
 */
import { defineLocaleNamespace } from "@academorix/api";

/** The `care.medical` namespace: the console medical page's access words, loaded by the console and the desktop app. */
export const careMedicalLocale = defineLocaleNamespace({
  id: "care.medical",
  surfaces: ["console", "desktop"],
  visibility: "module",
  legal: [],
  movedFrom: "console.care.medicalAccess",
});
