/*
 * The links the Developers page (webhooks settings) offers to the public API reference (ACA-1251,
 * row G6): pure helpers, no React, node-testable.
 *
 * There is no in-console request runner: the reference in the Help Centre shows a copy-ready
 * request for every call, and the launcher opens it in the reader's language (English, Arabic
 * or Russian; any other language reads the English pages, the Help Centre has no other prefix).
 */

/** The public Help Centre (apps/academorix/docs, `SITE_URL`). */
export const HELP_CENTRE_URL = "https://help.academorix.com";

/** The public API's base address, as the reference prints it in every sample. */
export const API_BASE_URL = "https://api.academorix.com";

/** The languages the Help Centre serves (`i18n.languages` in apps/academorix/docs). */
export type HelpCentreLanguage = "en" | "ar" | "ru";

const HELP_CENTRE_LANGUAGES = ["en", "ar", "ru"] as const satisfies readonly HelpCentreLanguage[];

/** What a launcher button opens. */
export type ApiReferenceTarget = "reference" | "events";

const PATHS: Record<ApiReferenceTarget, string> = {
  reference: "/developers/get-started/introduction",
  events: "/developers/webhooks/catalog",
};

/** The Help Centre language for a console locale (`pt-BR` reads `pt`, so English). */
export function helpCentreLanguage(locale: string): HelpCentreLanguage {
  const base = locale.trim().toLowerCase().split(/[-_]/)[0] ?? "";
  return HELP_CENTRE_LANGUAGES.find((l) => l === base) ?? "en";
}

/** The address of a reference page in the reader's language. */
export function apiReferenceUrl(target: ApiReferenceTarget, locale: string): string {
  return `${HELP_CENTRE_URL}/${helpCentreLanguage(locale)}${PATHS[target]}`;
}
