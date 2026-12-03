/**
 * The console assessment detail words (ACA-377, backlog row 12.29, plan section 28), a locale
 * namespace (ADR 0084 sections 2 and 10.1, ACA-3070), in
 * `apps/academorix/console/assets/lang/<locale>/development.assessment.json`.
 *
 * One assessment under Development (`/development/assessments/:athleteId/:assessmentId`): its
 * facts, current against previous against target per category, the recommendations and the
 * history. The flat catalogue is frozen, so the words live here; English first-hand, Arabic and
 * the other languages drafted for a native read. Code reads them by their dotted keys under
 * `movedFrom`, as the console catalogue loader (`src/build/catalog-modules.plugin.ts`) adds them
 * back.
 */
import { defineLocaleNamespace } from "@academorix/api";

/** The `development.assessment` namespace: the assessment detail words, console and desktop. */
export const developmentAssessmentLocale = defineLocaleNamespace({
  id: "development.assessment",
  surfaces: ["console", "desktop"],
  visibility: "module",
  legal: [],
  movedFrom: "console.development.assessment",
});
