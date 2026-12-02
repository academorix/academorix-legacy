/**
 * The account page's locale namespace (ADR 0084 sections 2 and 10.1, ACA-3070).
 *
 * The words of the console account page (`routes/account.tsx`, ACA-2852) live in
 * `apps/academorix/console/assets/lang/<locale>/account.json`, out of the shared flat catalogue. They
 * moved from `auth.account.*`, and code still reads them by those keys: the console's catalogue loader
 * (`src/build/catalog-modules.plugin.ts`) and the i18n check put each key back under `movedFrom` until
 * the console wave rewrites the reads to typed `account::<path>` keys.
 */
import { defineLocaleNamespace } from "@academorix/api";

/** The `account` namespace: the console account page, loaded by the console and the desktop app. */
export const accountLocale = defineLocaleNamespace({
  id: "account",
  surfaces: ["console", "desktop"],
  visibility: "module",
  legal: [],
  movedFrom: "auth.account",
});
