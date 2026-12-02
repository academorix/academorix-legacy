/**
 * The console people words' locale namespace (ADR 0084 sections 2 and 10.1, ACA-3070).
 *
 * Starts with the guardian-return words promo2-wb added (`console.people.guardianReturn.*`: the reason a
 * guardian left and the safeguarding-lead notice of the confirm surface, ACA-2769), in
 * `apps/academorix/console/assets/lang/<locale>/people.json`, nested by path. Code still reads them by
 * their old dotted keys: the console's catalogue loader (`src/build/catalog-modules.plugin.ts`) and the
 * i18n check put each key back under `movedFrom` until the console wave rewrites the reads to typed
 * `people::<path>` keys. `tier.noSafeguardingLead` is both a message and the prefix of its action label,
 * so the action stays one dotted leaf (`noSafeguardingLead.action`) under `tier`.
 */
import { defineLocaleNamespace } from "@academorix/api";

/** The `people` namespace: console people words, loaded by the console and the desktop app. */
export const peopleLocale = defineLocaleNamespace({
  id: "people",
  surfaces: ["console", "desktop"],
  visibility: "module",
  legal: [],
  movedFrom: "console.people",
});
