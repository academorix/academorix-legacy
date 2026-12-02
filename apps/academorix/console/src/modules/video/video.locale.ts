/**
 * The console video words' locale namespace (ADR 0084 sections 2 and 10.1, ACA-3070).
 *
 * Starts with `console.video.upload.unavailable` (the upload notice of the trial-video and match-review
 * screens), in `apps/academorix/console/assets/lang/<locale>/video.json`. The other `console.video.*` keys
 * stay in the flat catalogue until the console wave moves them here. Code still reads the moved key by
 * its old name: the console's catalogue loader (`src/build/catalog-modules.plugin.ts`) and the i18n check
 * put it back under `movedFrom`. Bengali, Malayalam and Simplified Chinese have no reviewed text for it
 * yet, so it falls back to English there.
 */
import { defineLocaleNamespace } from "@academorix/api";

/** The `video` namespace: console video words, loaded by the console and the desktop app. */
export const videoLocale = defineLocaleNamespace({
  id: "video",
  surfaces: ["console", "desktop"],
  visibility: "module",
  legal: [],
  movedFrom: "console.video",
});
