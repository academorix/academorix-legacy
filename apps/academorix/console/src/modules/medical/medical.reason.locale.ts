/**
 * The console's medical read reason words (ACA-3500 / ACA-3960), a locale namespace (ADR 0084
 * sections 2 and 10.1, ACA-3070), in `apps/academorix/console/assets/lang/<locale>/medical.reason.json`.
 *
 * Medical staff opening someone else's child's medical card from a session's register pick a
 * listed reason when the server asks (`medical_read_reason_required`). The words are the phone's
 * reviewed ones (`mobile.medicalAccess`, every language), so a reason reads the same on both. Code
 * reads them by their dotted keys under `movedFrom`, as the other console namespaces do.
 */
import { defineLocaleNamespace } from "@academorix/api";

/** The `medical.reason` namespace: console medical read reason words, console and desktop. */
export const medicalReasonLocale = defineLocaleNamespace({
  id: "medical.reason",
  surfaces: ["console", "desktop"],
  visibility: "module",
  legal: [],
  movedFrom: "console.medicalReason",
});
