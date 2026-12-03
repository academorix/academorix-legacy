/**
 * The console Media day words locale namespace (ADR 0084 sections 2 and 10.1, ACA-3070; ACA-3952).
 *
 * The portraits page words (ACA-867, ported by ACA-3952): the job list, the request sheet and the cancel
 * dialog, in `apps/academorix/console/assets/lang/<locale>/mediaday.json` (en, ar and ten more). They were
 * written for the flat catalogue on 2 Dec and land here because the flat catalogue is frozen. Code reads
 * them by their dotted keys under `movedFrom`; the console catalogue loader
 * (`src/build/catalog-modules.plugin.ts`) adds them back there. Other languages fall back to English.
 * The page stays behind the `mediaday` module flag (off) until the Media day DPIA is signed (ACA-1458).
 */
import { defineLocaleNamespace } from "@academorix/api";

/** The `mediaday` namespace: console Media day words, loaded by the console and the desktop app. */
export const mediadayLocale = defineLocaleNamespace({
  id: "mediaday",
  surfaces: ["console", "desktop"],
  visibility: "module",
  legal: [],
  movedFrom: "console.mediaday",
});
