/**
 * The phone's community words' locale namespace (ADR 0084 sections 2 and 10.1, ACA-3070).
 *
 * Starts with the community video consent words (ACA-3163, CTO ruling 2 Dec, FIG-88): the
 * `community_video` kind's label and descriptions in the Consent Centre, and the one-time ask on the
 * community video screen, in `apps/academorix/mobile/assets/lang/<locale>/community.phone.json`
 * (en + ar). The descriptions are a marked PLACEHOLDER until the owner signs the privacy agent's
 * draft; the guard test (@academorix/api `community-video-placeholder.test.ts`) fails if it
 * could reach a family. The other `mobile.community.*` keys stay in the flat catalogue. Until the phone's
 * generated namespace loader lands, `src/functions/phone-namespaces.function.ts` adds these words to
 * each language's catalogue under `movedFrom`; other languages fall back to English.
 */
import { defineLocaleNamespace } from "@academorix/api";

/** The `community.phone` namespace: the phone's community words. */
export const communityPhoneLocale = defineLocaleNamespace({
  id: "community.phone",
  surfaces: ["mobile"],
  visibility: "module",
  legal: [],
  movedFrom: "mobile.community",
});
