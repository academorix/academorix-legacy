/**
 * The phone's Academorix AI words' locale namespace (ADR 0084 sections 2 and 10.1, ACA-3070, ACA-3880).
 *
 * Starts with the board AssistantPhone / AssistantPhoneStates words (ACA-3880): the saved-conversation
 * row's swipe labels for screen readers (a swipe shows Delete) and the Connected apps audit line, in
 * `apps/academorix/mobile/assets/lang/<locale>/ai.phone.json` (en + ar). The other `mobile.ai.*` keys
 * stay in the flat catalogue. Until the phone's generated namespace loader lands,
 * `src/functions/phone-namespaces.function.ts` adds these words to each language's catalogue under
 * `movedFrom`; other languages fall back to English.
 */
import { defineLocaleNamespace } from "@academorix/api";

/** The `ai.phone` namespace: the phone's Academorix AI words. */
export const aiPhoneLocale = defineLocaleNamespace({
  id: "ai.phone",
  surfaces: ["mobile"],
  visibility: "module",
  legal: [],
  movedFrom: "mobile.ai",
});
