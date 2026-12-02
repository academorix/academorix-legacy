/**
 * The console organization single sign-on words' locale namespace (ADR 0084 sections 2 and 10.1;
 * ACA-2677 finding 1, CTO ruling 2 Dec 2026).
 *
 * Starts with the "finish single sign-on setup" notice of the organization home: the Ops floor
 * requires single sign-on, but the organization's connection hasn't passed a test sign-in, so the
 * floor doesn't bind it yet. Words in `apps/academorix/console/assets/lang/<locale>/organization.sso.json`
 * (English and Arabic first-hand, the other thirteen catalogues machine-drafted); they never lived in
 * the flat catalogue. Code reads them by their dotted keys under `movedFrom`, as the console's
 * catalogue loader (`src/build/catalog-modules.plugin.ts`) adds them back.
 */
import { defineLocaleNamespace } from "@academorix/api";

/** The `organization.sso` namespace: organization single sign-on words, console and desktop app. */
export const organizationSsoLocale = defineLocaleNamespace({
  id: "organization.sso",
  surfaces: ["console", "desktop"],
  visibility: "module",
  legal: [],
  movedFrom: "console.settings.organization.ssoSetup",
});
