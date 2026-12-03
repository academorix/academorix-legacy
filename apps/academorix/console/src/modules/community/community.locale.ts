/**
 * The console community words' locale namespace (ADR 0084 sections 2 and 10.1, ACA-3070).
 *
 * Starts with the "child without a photo yes" report reason (ACA-3280), its help line and the report
 * sheet's two thank-you lines for it (taken down, or already down and being checked), which the report
 * sheet and the moderation queue read as `console.community.reason.no_photo_consent(.help)` and
 * `console.community.report.doneConsent(Checking)`, in
 * `apps/academorix/console/assets/lang/<locale>/community.json`. The other `console.community.*` keys
 * stay in the flat catalogue until the console wave moves them here. Code still reads the words by
 * their dotted keys: the console's catalogue loader (`src/build/catalog-modules.plugin.ts`) and the
 * i18n check put them back under `movedFrom`.
 */
import { defineLocaleNamespace } from "@academorix/api";

/** The `community` namespace: console community words, loaded by the console and the desktop app. */
export const communityLocale = defineLocaleNamespace({
  id: "community",
  surfaces: ["console", "desktop"],
  visibility: "module",
  legal: [],
  movedFrom: "console.community",
});
