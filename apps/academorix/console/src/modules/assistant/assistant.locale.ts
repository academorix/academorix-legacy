/**
 * The console assistant words' locale namespace (ADR 0084 sections 2 and 10.1, ACA-3070, ACA-2554).
 *
 * Starts with `console.assistant.settings.provider.athleteDataNote` (Settings, AI: athlete data stays on
 * Amazon Bedrock in Sweden whichever provider the academy chooses), in
 * `apps/academorix/console/assets/lang/<locale>/assistant.json`, nested by path. The other
 * `console.assistant.*` keys stay in the flat catalogue until the console wave moves them here. Code still
 * reads the moved key by its old name: the console's catalogue loader (`src/build/catalog-modules.plugin.ts`)
 * and the i18n check put it back under `movedFrom`.
 */
import { defineLocaleNamespace } from "@academorix/api";

/** The `assistant` namespace: console assistant words, loaded by the console and the desktop app. */
export const assistantLocale = defineLocaleNamespace({
  id: "assistant",
  surfaces: ["console", "desktop"],
  visibility: "module",
  legal: [],
  movedFrom: "console.assistant",
});
