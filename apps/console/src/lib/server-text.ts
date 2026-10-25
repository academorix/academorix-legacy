import { setApiErrorLocalizer } from "@academorix/api";
import { localizeServerText } from "@academorix/i18n";

/*
 * English sentences the API and the shared validators produce (errors, validator problems,
 * server-built labels) in the UI language, from the `server` catalogs of @academorix/i18n.
 * The catalogs load with the language (ConsoleI18n); until then — and in English — text passes
 * through unchanged. Every `ApiError` message reads in the same language.
 */
let current: (text: string) => string = (text) => text;

/** `text` in the UI language (unchanged when unknown). */
export const serverText = (text: string): string => current(text);

const LOADERS: Record<string, () => Promise<Record<string, string>>> = {
  ar: () => import("@academorix/i18n/locales/ar/server.json").then((m) => m.default),
  ru: () => import("@academorix/i18n/locales/ru/server.json").then((m) => m.default),
};

/** Switch to `catalog`'s language (`en`, `ar`, `ru`); resolves once its sentences are loaded. */
export async function loadServerText(catalog: string): Promise<void> {
  const load = LOADERS[catalog];
  if (!load) {
    current = (text) => text;
  } else {
    const [source, target] = await Promise.all([
      import("@academorix/i18n/locales/en/server.json").then((m) => m.default),
      load(),
    ]);
    current = (text) => localizeServerText(text, source, target);
  }
  setApiErrorLocalizer(current);
}
