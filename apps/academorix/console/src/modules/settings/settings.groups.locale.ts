/**
 * The console settings group titles' locale namespace (ADR 0084 sections 2 and 10.1; ACA-3989).
 *
 * Starts with the titles of the settings framework groups that shipped without one (`limits` on the
 * assistant page, `naming` on general, `showcase` on platform, `incidents` on privacy), which rendered
 * their raw id beside "Coaching" and "Units" and failed the console's settings-titles gate
 * (`scripts/check-settings-titles.mjs`). Words in
 * `apps/academorix/console/assets/lang/<locale>/settings.groups.json`, one leaf per group id (English
 * first-hand, the other fourteen catalogues machine-drafted); they never lived in the flat catalogue.
 * Code reads them by their dotted keys under `movedFrom` (`settingGroup.<id>`), as the console's
 * catalogue loader (`src/build/catalog-modules.plugin.ts`) adds them back.
 */
import { defineLocaleNamespace } from "@academorix/api";

/** The `settings.groups` namespace: settings framework group titles, console and desktop app. */
export const settingsGroupsLocale = defineLocaleNamespace({
  id: "settings.groups",
  surfaces: ["console", "desktop"],
  visibility: "module",
  legal: [],
  movedFrom: "settingGroup",
});
