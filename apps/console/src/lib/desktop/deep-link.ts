/*
 * What a link opened in the desktop app means. Pure (no imports): the OS hands the app either
 * `academorix://…` (the registered scheme) or, from inside the app, a console https link. Nothing in
 * a link is trusted: a path must be an in-app path, an auth callback must carry well-formed values.
 *
 *   academorix://auth/callback?code=…&state=…   browser sign-in finished (docs/adr/0021)
 *   academorix://open?path=/people/athletes     open an in-app page (the web's "Open in the app")
 *   academorix://open/people/athletes           the same, as a path
 *   https://<console origin>/people/athletes    a console link followed inside the app
 */

export type DeepLink =
  | { kind: "auth"; code: string; state: string }
  | { kind: "path"; path: string };

const CODE = /^[A-Za-z0-9_-]{43}$/;
const STATE = /^[A-Za-z0-9_-]{16,128}$/;

/**
 * An in-app path (`/x?y#z`) or null: root-relative, never protocol-relative, no control characters
 * or backslashes. The auth pages are the app's own business, never a link's: a link must not be
 * able to push a page that signs in or out.
 */
export function safeAppPath(path: string | null | undefined): string | null {
  if (!path) return null;
  if (!path.startsWith("/") || path.startsWith("//")) return null;
  // eslint-disable-next-line no-control-regex
  if (/[\\\u0000-\u001f]/.test(path)) return null;
  if (/^\/(desktop\/sign-in|sign-in|signed-out|session-expired)(\/|\?|#|$)/.test(path)) return null;
  return path;
}

/** Parse a link; `consoleOrigin` is the web console's origin (https links on it open in the app). */
export function parseDeepLink(raw: string, consoleOrigin: string | null): DeepLink | null {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  if (url.protocol === "academorix:") {
    // `academorix://auth/callback` parses as host "auth", pathname "/callback".
    if (url.host === "auth" && url.pathname.replace(/\/+$/, "") === "/callback") {
      const code = url.searchParams.get("code") ?? "";
      const state = url.searchParams.get("state") ?? "";
      return CODE.test(code) && STATE.test(state) ? { kind: "auth", code, state } : null;
    }
    if (url.host === "open") {
      const rest = url.pathname + url.search + url.hash;
      const path = safeAppPath(url.searchParams.get("path") ?? (rest === "/" ? null : rest));
      return path ? { kind: "path", path } : null;
    }
    return null;
  }
  if (url.protocol === "https:" && consoleOrigin && url.origin === consoleOrigin) {
    const path = safeAppPath(url.pathname + url.search + url.hash);
    return path ? { kind: "path", path } : null;
  }
  return null;
}
