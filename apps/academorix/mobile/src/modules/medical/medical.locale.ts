/**
 * The phone's medical card words' locale namespace (ADR 0084 sections 2 and 10.1, ACA-3070, ACA-3195).
 *
 * New words of the on-duty coach's medical card (`src/app/medical/[athleteId].tsx`,
 * `src/components/safety/medical-card-view.tsx`; board ShotMedicalCardPhone) live in
 * `apps/academorix/mobile/assets/lang/<locale>/medical.json`, never in the shared flat catalogue. Until the
 * phone reads typed `<namespace>::<path>` keys, code names each word under the `mobile.medicalCard` prefix:
 * the phone's catalogue loader (`src/functions/phone-namespaces.function.ts`) and the i18n check put the namespace
 * back under `movedFrom`.
 */
import { defineLocaleNamespace } from "@academorix/api";

/** The `medical` namespace: the phone's medical card words, loaded by the phone app only. */
export const medicalLocale = defineLocaleNamespace({
  id: "medical",
  surfaces: ["mobile"],
  visibility: "module",
  legal: [],
  movedFrom: "mobile.medicalCard",
});
