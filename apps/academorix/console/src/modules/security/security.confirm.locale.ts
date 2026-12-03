/**
 * The console "Confirm it's you" words' locale namespace (ADR 0084 sections 2 and 10.1; ACA-3565).
 *
 * The settings page Settings → Roles and permissions → Confirm it's you (board SettingsStepUp,
 * `components/dashboard/settings/step-up-page.tsx`): what always asks for a passkey or an app code,
 * the academy's own rows, what staff see and the save bar. Words in
 * `apps/academorix/console/assets/lang/<locale>/security.confirm.json` (English and Arabic first-hand,
 * the other thirteen catalogues drafted); they never lived in the flat catalogue. Code reads them by
 * their dotted keys under `movedFrom`, as the console's catalogue loader
 * (`src/build/catalog-modules.plugin.ts`) adds them back.
 */
import { defineLocaleNamespace } from "@academorix/api";

/** The `security.confirm` namespace: the "Confirm it's you" settings words, console and desktop app. */
export const securityConfirmLocale = defineLocaleNamespace({
  id: "security.confirm",
  surfaces: ["console", "desktop"],
  visibility: "module",
  legal: [],
  movedFrom: "console.settings.stepUp",
});
