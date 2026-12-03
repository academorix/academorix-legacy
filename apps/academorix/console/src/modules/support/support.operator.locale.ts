/**
 * The console operator view's support words' locale namespace (ADR 0084 sections 2 and 10.1, ACA-3070;
 * ACA-2638, ported by ACA-3951).
 *
 * Starts with "Continue the support session" (the operator view continues a session started in Ops,
 * `/operator?session=<id>`), in `apps/academorix/console/assets/lang/<locale>/support.operator.json`, nested by
 * path. The other `support.operator.*` keys stay in the flat catalogue until the console wave moves them.
 * Code reads these words by their dotted keys under `movedFrom`; the console's catalogue loader
 * (`src/build/catalog-modules.plugin.ts`) and the i18n check put them back there.
 */
import { defineLocaleNamespace } from "@academorix/api";

/** The `support.operator` namespace: the operator view's continue words, console and desktop app. */
export const supportOperatorLocale = defineLocaleNamespace({
  id: "support.operator",
  surfaces: ["console", "desktop"],
  visibility: "module",
  legal: [],
  movedFrom: "support.operator.continueSession",
});
