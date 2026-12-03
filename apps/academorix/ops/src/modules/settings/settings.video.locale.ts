/**
 * The ops video settings words' locale namespace (ADR 0084 sections 2 and 10.1, ACA-3070, ACA-3996).
 *
 * Starts with the description of the operator-only platform setting
 * `video.metering.cloudRunMicrosPerHour` (ACA-3996, CTO ruling 3 Dec 2026: no video CPU job runs in
 * Doha; the operator line says "Milan, waiting for capacity"), moved out of the flat catalogue with
 * its new words, in `apps/academorix/ops/assets/lang/<locale>/settings.video.json`, nested by path.
 * The setting is operator-only at platform scope, so only the ops platform settings screen draws it
 * (the console never routes an operator-only setting): the namespace belongs to ops. The setting's
 * label and the other `setting.video.*` keys stay in the flat catalogue. Code reads the moved key by
 * its old dotted name: the ops console's catalogue loader (`src/components/i18n/namespaces.ts`) and the
 * i18n check put it back under `movedFrom`. Bengali, Malayalam and Simplified Chinese have no text for
 * it yet, so it falls back to English there.
 */
import { defineLocaleNamespace } from "@academorix/api";

/** The `settings.video` namespace: ops video settings words, loaded by the ops console only. */
export const settingsVideoLocale = defineLocaleNamespace({
  id: "settings.video",
  surfaces: ["ops"],
  visibility: "module",
  legal: [],
  movedFrom: "setting.video.metering",
});
