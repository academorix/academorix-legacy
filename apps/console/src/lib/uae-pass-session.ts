import { uaePassLogoutUrl } from "@academorix/identity";

/*
 * Sign-out also signs out of UAE PASS (backlog 16.4, ADR 0011 §9) — but only when this tab's
 * session was started by UAE PASS. The mark is set just before the redirect to UAE PASS and
 * read once at sign-out. Tab storage: it only says "send the browser to UAE PASS logout".
 */
const KEY = "academorix.uaepass.session";

function store(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.sessionStorage;
  } catch {
    return null; // storage blocked: sign-out still works, UAE PASS keeps its own session
  }
}

export function markUaePassSession(): void {
  try {
    store()?.setItem(KEY, "1");
  } catch {
    /* quota / private mode: best effort */
  }
}

/** The UAE PASS logout URL to open after our sign-out, or null; clears the mark either way. */
export function takeUaePassLogout(
  production: boolean,
  returnTo: string,
  s: Storage | null = store(),
): string | null {
  try {
    if (s?.getItem(KEY) !== "1") return null;
    s.removeItem(KEY);
  } catch {
    return null;
  }
  return uaePassLogoutUrl(production, returnTo);
}
