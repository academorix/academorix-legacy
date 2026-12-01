/*
 * UAE PASS (backlog 16.4, ADR 0011 §9). The provider id the server registers (generic OAuth,
 * `services/platform/identity/accounts/src/modules/identity/services/uae-pass.service.ts`) and the browser sign-out redirect: UAE PASS keeps
 * its own SSO cookie on its host, so ending our session alone leaves the person signed in there.
 */
export const UAE_PASS = "uaepass" as const;

/** Web login level (`acr_values`): the console and the app's browser fallback. */
export const UAE_PASS_ACR_WEB = "urn:safelayer:tws:policies:authentication:level:low";
/** App-to-app login level (`acr_values`, BL 16.5): only when the UAE PASS app is installed. */
export const UAE_PASS_ACR_APP = "urn:digitalid:authentication:flow:mobileondevice";

/**
 * The `?error=` code the server puts on the error callback when UAE PASS answered an SOP1
 * (unverified, mobile + email only) account: it is neither signed in nor linked, and the surface
 * shows the "upgrade your UAE PASS account" message (ADR 0011 §4).
 */
export const UAE_PASS_SOP1_ERROR = "uaepass_sop1" as const;

export type UaePassUiLocale = "en" | "ar";

/** UAE PASS pages come in English and Arabic only: Arabic for an Arabic UI, English otherwise. */
export function uaePassUiLocale(locale: string | null | undefined): UaePassUiLocale {
  return locale?.trim().toLowerCase().startsWith("ar") ? "ar" : "en";
}

/**
 * The per-request authorize parameters a surface sends with the UAE PASS sign-in / link call
 * (`additionalParams`). The server keeps only these two keys and only the allowed values.
 */
export function uaePassAuthorizationParams(
  locale: string | null | undefined,
  acr: typeof UAE_PASS_ACR_WEB | typeof UAE_PASS_ACR_APP = UAE_PASS_ACR_WEB,
): { acr_values: string; ui_locales: UaePassUiLocale } {
  return { acr_values: acr, ui_locales: uaePassUiLocale(locale) };
}

/** True when an error callback's `error` value is the SOP1 refusal. */
export function isUaePassSop1Error(error: string | null | undefined): boolean {
  return error === UAE_PASS_SOP1_ERROR;
}

export function uaePassHost(production: boolean): string {
  return production ? "https://id.uaepass.ae" : "https://stg-id.uaepass.ae";
}

/** `/idshub/logout` clears the UAE PASS session, then returns the browser to `redirectUri`. */
export function uaePassLogoutUrl(production: boolean, redirectUri: string): string {
  return `${uaePassHost(production)}/idshub/logout?redirect_uri=${encodeURIComponent(redirectUri)}`;
}
