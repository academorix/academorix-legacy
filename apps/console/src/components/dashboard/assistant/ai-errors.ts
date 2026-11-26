import type { AiFailure } from "@academorix/api";
import type { AcademorixMessageKey } from "@academorix/i18n/definitions";

export { aiFailure, aiFailureOf, type AiFailure } from "@academorix/api";

/*
 * Why the engine didn't answer, as one catalog key (the server's codes + stable messages,
 * mapped by `aiFailure` in @academorix/api). "off" and "notConfigured" let the panel offer
 * the admin the fix.
 */
export const AI_FAILURE_KEY: Record<AiFailure, AcademorixMessageKey> = {
  off: "console.assistant.error.off",
  notConfigured: "console.assistant.error.notConfigured",
  cap: "console.assistant.error.cap",
  rate: "console.assistant.error.rate",
  budget: "console.assistant.error.budget",
  denied: "console.assistant.error.denied",
  notFound: "console.assistant.error.notFound",
  unavailable: "console.assistant.error.unavailable",
  noConsent: "console.assistant.error.noConsent",
  refused: "console.assistant.error.refused",
  generic: "console.assistant.error.generic",
};
