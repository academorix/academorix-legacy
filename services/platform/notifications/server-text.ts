import type { EmailLocale } from "@academorix/emails";
import ar from "@academorix/i18n/locales/ar/server.json";
import en from "@academorix/i18n/locales/en/server.json";
import ru from "@academorix/i18n/locales/ru/server.json";
import { localizeServerText } from "@academorix/i18n/server-text";

/*
 * Producers write push / in-app / digest copy in English; the reader gets it in their language
 * through the shared `server` catalogs (packages/figentra/i18n/locales/<lang>/server.json).
 * A sentence the catalogs don't know is sent as written.
 */
const TARGETS: Readonly<Record<string, Readonly<Record<string, string>>>> = { ar, ru };

/** `text` in `locale`; English, or an unknown sentence, is returned unchanged. Pure. */
export function serverText(text: string, locale: EmailLocale): string {
  return locale === "en" ? text : localizeServerText(text, en, TARGETS[locale]);
}

/** A notification's title and body in `locale`. Pure. */
export function localizedCopy<T extends { title: string; body: string }>(
  n: T,
  locale: EmailLocale,
): T {
  return locale === "en"
    ? n
    : { ...n, title: serverText(n.title, locale), body: serverText(n.body, locale) };
}
