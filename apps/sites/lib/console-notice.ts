import type { ConsoleNoticeOptions } from "@academorix/console-notice";

/**
 * What an academy site passes to the DevTools warning (ACA-2865, `@academorix/console-notice`).
 *
 * Every academy gets the warning only (`brand: false`): no Academorix mark and no hiring line. The
 * site data from `/sites/resolve` carries no white-label signal yet, so a site cannot tell a branded
 * academy from a white-label one, and the safe answer for all of them is the plain warning, so a
 * white-label academy never shows our mark in its own console. Branded academies get the mark back
 * with the backend follow-up "white-label flag on /sites/resolve": once that field exists, this
 * function reads it. Until then nothing about the academy decides the variant, so the signature
 * takes only the page's language and whether this is a production build.
 */
export function siteNoticeOptions(locale: string, production: boolean): ConsoleNoticeOptions {
  return { production, locale, brand: false };
}
