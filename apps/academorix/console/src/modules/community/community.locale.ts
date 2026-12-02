/**
 * The console community words' locale namespace (ADR 0084 sections 2 and 10.1, ACA-3070).
 *
 * Starts with the community video consent words (ACA-3163, CTO ruling 2 Dec, FIG-88): the
 * `community_video` kind's label and description in the staff consent views, and the Live tab's
 * note on who appears, in `apps/academorix/console/assets/lang/<locale>/community.json` (en + ar).
 * The description is a marked PLACEHOLDER until the owner signs the privacy agent's draft; the
 * guard test (@academorix/api `community-video-placeholder.test.ts`) fails if it could reach a family. The other
 * `console.community.*` keys stay in the flat catalogue until the console wave moves them here.
 * Code reads these words by their dotted keys under `movedFrom`; the console's catalogue loader
 * (`src/build/catalog-modules.plugin.ts`) adds them back there. Other languages fall back to English.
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
