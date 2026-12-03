/**
 * The phone's player card share words' locale namespace (ADR 0084 sections 2 and 10.1, ACA-3070, ACA-3607).
 *
 * Words for the card share sheet (board MobileFamilyPlayerCard frame 9: "Share Zayd's card", the
 * picture that leaves the phone, the privacy checks "First name only. No team or academy name." and
 * "A drawn character, not a photo.", "Share image") live in
 * `apps/academorix/mobile/assets/lang/<locale>/card.share.json`, never in the shared flat catalogue. Until
 * the phone reads typed `<namespace>::<path>` keys, code names each word under the `mobile.cardShare`
 * prefix: the phone's catalogue loader (`src/functions/phone-namespaces.function.ts`) and the i18n check put the
 * namespace back under `movedFrom`.
 */
import { defineLocaleNamespace } from "@academorix/api";

/** The `card.share` namespace: the phone's card share sheet words, loaded by the phone app only. */
export const cardShareLocale = defineLocaleNamespace({
  id: "card.share",
  surfaces: ["mobile"],
  visibility: "module",
  legal: [],
  movedFrom: "mobile.cardShare",
});
