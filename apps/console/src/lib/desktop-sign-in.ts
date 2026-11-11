/*
 * Sign-in inside the desktop app's window. The window is not a browser: a passkey needs a web
 * origin the app does not have, an emailed link opens in the system browser and signs that
 * browser in, and a provider's page (Google, Apple, UAE Pass) is another site, which the window
 * never loads. So the window offers the methods that finish in it: the password (with the
 * second step). Pure, so it is tested (`scripts/desktop-sign-in.test.mjs`).
 */

/** The sign-in methods that work in the desktop window, in the order given. */
export function windowSignInMethods<M extends string>(methods: readonly M[]): M[] {
  return methods.filter((m) => m === "password");
}

/** No provider redirect finishes in the window. */
export const windowSocialProviders = <P extends string>(_providers: readonly P[]): P[] => [];
