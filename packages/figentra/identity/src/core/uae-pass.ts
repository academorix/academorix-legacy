/*
 * UAE PASS (backlog 16.4, ADR 0011 §9). The provider id the server registers (generic OAuth,
 * `services/platform/identity/uae-pass.ts`) and the browser sign-out redirect: UAE PASS keeps
 * its own SSO cookie on its host, so ending our session alone leaves the person signed in there.
 */
export const UAE_PASS = "uaepass" as const;

export function uaePassHost(production: boolean): string {
  return production ? "https://id.uaepass.ae" : "https://stg-id.uaepass.ae";
}

/** `/idshub/logout` clears the UAE PASS session, then returns the browser to `redirectUri`. */
export function uaePassLogoutUrl(production: boolean, redirectUri: string): string {
  return `${uaePassHost(production)}/idshub/logout?redirect_uri=${encodeURIComponent(redirectUri)}`;
}
