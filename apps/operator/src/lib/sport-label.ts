import { shareSportName, SPORTS } from "@academorix/domain";

/*
 * A sport's name in the Ops language, from the sport registry (never typed here). A pseudo-locale
 * or any language the registry has no names for reads English.
 */

type ShareLocale = Parameters<typeof shareSportName>[1];
type SportKey = Parameters<typeof shareSportName>[0];

const SHARE_LOCALES: readonly string[] = ["en", "ar", "ru"];

export function sportLabel(key: string, locale: string): string {
  const l = (SHARE_LOCALES.includes(locale) ? locale : "en") as ShareLocale;
  return shareSportName(key as SportKey, l);
}

/** The sports a template can suit: every registry sport but the generic one. */
export const TEMPLATE_SPORTS: readonly string[] = Object.keys(SPORTS).filter(
  (k) => k !== "generic",
);
