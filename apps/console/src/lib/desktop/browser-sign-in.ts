import { identity } from "../identity";
import { invoke } from "./runtime";
import { authCallbackUrl, browserSignInUrl, createPkce, type Pkce } from "./pkce";

/*
 * Desktop sign-in through the system browser (docs/adr/0021, backlog 3D.4). Why not the webview:
 * passkeys (WebAuthn differs per webview: WKWebView, WebView2, WebKitGTK), Google / Apple, UAE PASS
 * and SSO all need a real https origin with the member's own browser, extensions and password
 * manager. The app opens the console's `/desktop/sign-in` page there; the page hands a one-time code
 * back over `academorix://auth/callback`, redeemed with the PKCE verifier kept here.
 */

const PENDING_KEY = "academorix.console.desktopSignIn";
/** How long the app waits for the browser before the attempt is dropped. */
export const SIGN_IN_WAIT_MS = 5 * 60_000;

interface Pending extends Pkce {
  startedAt: number;
  next: string;
}

const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());
export const subscribePending = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};

function read(now = Date.now()): Pending | null {
  try {
    const raw = window.sessionStorage.getItem(PENDING_KEY);
    if (!raw) return null;
    const p = JSON.parse(raw) as Pending;
    if (!p.verifier || !p.state || now - p.startedAt > SIGN_IN_WAIT_MS) {
      window.sessionStorage.removeItem(PENDING_KEY);
      return null;
    }
    return p;
  } catch {
    return null;
  }
}

/** The attempt waiting for its browser callback (its challenge shows the confirmation code), or null. */
export function pendingSignIn(): { challenge: string; next: string } | null {
  const p = read();
  return p ? { challenge: p.challenge, next: p.next } : null;
}

export function cancelSignIn(): void {
  try {
    window.sessionStorage.removeItem(PENDING_KEY);
  } catch {
    /* nothing stored */
  }
  emit();
}

/** Open the system browser on the console's sign-in page. `consoleOrigin` is the web console. */
export async function startBrowserSignIn(consoleOrigin: string, next: string): Promise<void> {
  const pkce = await createPkce();
  const pending: Pending = { ...pkce, startedAt: Date.now(), next };
  window.sessionStorage.setItem(PENDING_KEY, JSON.stringify(pending));
  emit();
  try {
    await invoke("open_external", { url: browserSignInUrl(consoleOrigin, pkce) });
  } catch (e) {
    cancelSignIn();
    throw e;
  }
}

/**
 * The browser handed back `code` + `state`. Returns the attempt's verifier and where to go next,
 * or null when it is not ours (no attempt, a different state, too old): the link is ignored.
 * The attempt is consumed either way a code is used: one redemption per attempt.
 */
export function claimCallback(
  code: string,
  state: string,
  now = Date.now(),
): { code: string; verifier: string; next: string } | null {
  const p = read(now);
  if (!p || p.state !== state) return null;
  cancelSignIn();
  return { code, verifier: p.verifier, next: p.next };
}

/** The browser side: the signed-in page asks for a code, then hands it to the app. */
export async function handBackToApp(challenge: string, state: string): Promise<void> {
  const { code } = await identity.issueDesktopHandoff({ challenge });
  window.location.assign(authCallbackUrl(code, state));
}
