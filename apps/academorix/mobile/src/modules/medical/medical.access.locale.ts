/**
 * The phone's medical access words' locale namespace (ADR 0084 sections 2 and 10.1, ACA-3070, ACA-3500).
 *
 * Words for opening a child's medical profile as medical staff (the reason to open, board
 * MobileSafetyMedical frame 10; the "Opened at · Reason" line, frame 11) and the medical team list's
 * status filter (frame 8) live in `apps/academorix/mobile/assets/lang/<locale>/medical.access.json`, never in
 * the shared flat catalogue. Until the phone reads typed `<namespace>::<path>` keys, code names each word
 * under the `mobile.medicalAccess` prefix: the phone's catalogue loader (`src/functions/phone-namespaces.function.ts`)
 * and the i18n check put the namespace back under `movedFrom`.
 */
import { defineLocaleNamespace } from "@academorix/api";

/** The `medical.access` namespace: the phone's medical access words, loaded by the phone app only. */
export const medicalAccessLocale = defineLocaleNamespace({
  id: "medical.access",
  surfaces: ["mobile"],
  visibility: "module",
  legal: [],
  movedFrom: "mobile.medicalAccess",
});
