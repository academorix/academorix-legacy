/**
 * The phone's video words' locale namespace (ADR 0084 sections 2 and 10.1, ACA-3070, ACA-3996).
 *
 * Starts with the match video entry's "waiting for processing capacity" words (ACA-3996: an analysis
 * queued while there is no video worker yet; never an error, never an ETA), in
 * `apps/academorix/mobile/assets/lang/<locale>/video.phone.json` (every full catalogue; Bengali,
 * Malayalam and Simplified Chinese fall back to English). The other `mobile.video.*`
 * keys stay in the flat catalogue. Until the phone's generated namespace loader lands,
 * `src/functions/phone-namespaces.function.ts` adds these words to each language's catalogue under
 * `movedFrom`; other languages fall back to English.
 */
import { defineLocaleNamespace } from "@academorix/api";

/** The `video.phone` namespace: the phone's video words. */
export const videoPhoneLocale = defineLocaleNamespace({
  id: "video.phone",
  surfaces: ["mobile"],
  visibility: "module",
  legal: [],
  movedFrom: "mobile.video",
});
