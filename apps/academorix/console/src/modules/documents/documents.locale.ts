/**
 * The console documents words' locale namespace (ADR 0084 sections 2 and 10.1, ACA-3070).
 *
 * Starts with opening a child's document from its record, reason first (ACA-3225: the reason step, its
 * three choices and the "This view is logged" line of the viewer, `console.documents.*`), in
 * `apps/academorix/console/assets/lang/<locale>/documents.json`, nested by path. Code reads them by their
 * dotted keys: the console's catalogue loader (`src/build/catalog-modules.plugin.ts`) and the i18n check put
 * each key under `movedFrom` until the console wave rewrites the reads to typed `documents::<path>` keys.
 */
import { defineLocaleNamespace } from "@academorix/api";

/** The `documents` namespace: console documents words, loaded by the console and the desktop app. */
export const documentsLocale = defineLocaleNamespace({
  id: "documents",
  surfaces: ["console", "desktop"],
  visibility: "module",
  legal: [],
  movedFrom: "console.documents",
});
