import { setApiErrorLocalizer } from "@academorix/api";
import { serverTextFor } from "@academorix/i18n/definitions";

/*
 * English sentences the API and the shared validators produce (errors, validator problems,
 * server-built labels) in the app's language, from the `server` catalogs of @academorix/i18n.
 * AppI18n switches it with the language; every `ApiError` message follows.
 */
let current: (text: string) => string = (text) => text;

/** `text` in the app's language (unchanged when unknown). */
export const serverText = (text: string): string => current(text);

/** Use `catalog`'s language (`en`, `ar`, `ru`) for server text and API errors. */
export function setServerTextCatalog(catalog: string): void {
  current = serverTextFor(catalog);
  setApiErrorLocalizer(current);
}
