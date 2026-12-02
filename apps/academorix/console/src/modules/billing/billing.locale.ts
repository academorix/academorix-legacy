/**
 * The console billing words' locale namespace (ADR 0084 sections 2 and 10.1, ACA-3070; ACA-3030).
 *
 * Starts with `console.billing.addOns.comingFeature.*`: the line an add-on on sale shows for a feature
 * that is not ready yet (Showcase's video while it renders still pictures only, ACA-3162;
 * `addOnComingFeatures` in `@academorix/domain`), in `apps/academorix/console/assets/lang/<locale>/billing.json`.
 * The other `console.billing.*` keys stay in the flat catalogue until the console wave moves them here.
 * Code reads these words by their dotted key: the console's catalogue loader
 * (`src/build/catalog-modules.plugin.ts`) and the i18n check put them under `movedFrom`. All fifteen
 * languages have the text: English and Arabic written first-hand, the other thirteen translated for
 * review by the language reviewers.
 */
import { defineLocaleNamespace } from "@academorix/api";

/** The `billing` namespace: console billing words, loaded by the console and the desktop app. */
export const billingLocale = defineLocaleNamespace({
  id: "billing",
  surfaces: ["console", "desktop"],
  visibility: "module",
  legal: [],
  movedFrom: "console.billing",
});
