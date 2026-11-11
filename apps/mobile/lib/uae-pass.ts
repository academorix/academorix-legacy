import {
  isUaePassSop1Error,
  UAE_PASS_ACR_APP,
  UAE_PASS_ACR_WEB,
  uaePassAuthorizationParams,
} from "@academorix/identity";
import { Linking } from "react-native";

/** UAE PASS app-to-app (BL 16.5). The backend provider (BL 16.3) takes these as authorize params. */
export { UAE_PASS_ACR_APP, UAE_PASS_ACR_WEB };
/** Own-scheme callback registered in app.json (`scheme: academorix`). */
export const UAE_PASS_CALLBACK = "academorix://uaepass-callback";

/** Production and staging apps register different schemes (whitelisted by the UAE PASS plugin in app.config.ts). */
export async function isUaePassInstalled(
  can: (url: string) => Promise<boolean> = Linking.canOpenURL,
): Promise<boolean> {
  for (const u of ["uaepass://", "uaepassstg://"]) {
    try {
      if (await can(u)) return true;
    } catch {
      /* scheme not queryable: treat as not installed */
    }
  }
  return false;
}

/** `mobileondevice` only when the app is there; otherwise the web fallback. */
export const uaePassAcr = (installed: boolean) => (installed ? UAE_PASS_ACR_APP : UAE_PASS_ACR_WEB);

/**
 * The `authorizationParams` for a UAE PASS sign-in / link from the app (row 16.4): the app's
 * language (`ui_locales` en / ar; any other language gets English pages) and the login level
 * for the install state. The server keeps only these two keys.
 */
export function uaePassSignInParams(locale: string, installed: boolean) {
  return uaePassAuthorizationParams(locale, uaePassAcr(installed));
}

/**
 * The i18n keys of the notice to show when a UAE PASS callback came back refused because the
 * account is unverified (SOP1, `error=uaepass_sop1`): neither signed in nor linked. Null for
 * any other callback.
 */
export function uaePassRefusalNotice(
  callbackUrl: string,
): { title: "identity.uaePass.sop1.title"; body: "identity.uaePass.sop1.body" } | null {
  // Parsed by hand: React Native's URL has no working `searchParams`.
  const query = callbackUrl.split("#", 1)[0]!.split("?").slice(1).join("?");
  let error: string | null = null;
  for (const pair of query ? query.split("&") : []) {
    const [k, v = ""] = pair.split("=");
    if (k !== "error") continue;
    try {
      error = decodeURIComponent(v.replace(/\+/g, " "));
    } catch {
      return null;
    }
  }
  return isUaePassSop1Error(error)
    ? { title: "identity.uaePass.sop1.title", body: "identity.uaePass.sop1.body" }
    : null;
}
