/*
 * A staff invite being opened (ACA-2144). The emailed link `/i/<code>` (or an older email's
 * `/invite/accept?token=…`) is read ONCE, at boot, by `captureInviteLink` (lib/invite-capture.ts,
 * the first import of main.tsx): before the router, analytics or error reporting read the
 * address. The code is held in this module's memory only, the address bar becomes
 * `/invite/accept` (`history.replaceState`, so the history never keeps it) and the page asks for
 * no referrer. The invite page then exchanges it, once, for an httpOnly pending-invite cookie the
 * server sets (`useExchangeStaffInvite`); from then on the browser carries the invite. It never
 * appears in a URL, the history, `?next=`, sessionStorage or localStorage.
 *
 * While the invitee signs in or creates an account, this tab keeps a FLAG (no secret) in
 * sessionStorage, so every way back lands on the invite page instead of academy sign-up or
 * "use the app". The verification link opened in a new tab carries `?invite=1`, the same flag.
 */

/** Where the invite is shown, with nothing after the path. */
export const INVITE_PATH = "/invite/accept";

/** What the emailed link carried: the short code, or an older email's long token. */
export type HeldInvite = { code: string } | { token: string };

const KEY = "academorix.console.invite";
/** `/i/K7QM-4XPA`: the code's shape only (the server checks it). */
const CODE_LINK = /^\/i\/([0-9A-Za-z-]{4,16})\/?$/;
/** An older email's token (`<tenant id>.<random>`); anything else is ignored. */
const TOKEN = /^[\w.~-]{8,200}$/;

let held: HeldInvite | null = null;
let academySlug: string | null = null;

/** The invite in an address (path + query), or null. Pure: tested without a browser. */
export function inviteFromLocation(pathname: string, search: string): HeldInvite | null {
  const code = CODE_LINK.exec(pathname)?.[1];
  if (code) return { code };
  if (pathname.replace(/\/+$/, "") !== INVITE_PATH) return null;
  const token = new URLSearchParams(search).get("token");
  return token && TOKEN.test(token) ? { token } : null;
}

interface BootWindow {
  location: { pathname: string; search: string };
  history: { replaceState(data: unknown, unused: string, url: string): void };
  document?: Document;
}

/**
 * Boot: take the invite out of the address bar and hold it in memory. A no-op on any other page.
 * `replaceState` with no state drops the query, the hash and any router state at once.
 */
export function captureInviteLink(w: BootWindow): boolean {
  const found = inviteFromLocation(w.location.pathname, w.location.search);
  // A stored token from a build before ACA-2144 is dropped wherever the app opens.
  dropLegacyCopy();
  if (!found) return false;
  holdInvite(found);
  w.history.replaceState(null, "", INVITE_PATH);
  if (w.document) askNoReferrer(w.document);
  return true;
}

/** The router's fallback for an in-app `/i/<code>` (boot normally takes it first). */
export function holdInvite(invite: HeldInvite): void {
  held = invite;
  rememberInvite();
}

/** The invite read from the link, not exchanged yet (memory only). */
export const heldInvite = (): HeldInvite | null => held;

/** Forget the link: exchanged (the cookie holds it now) or refused. */
export function dropHeldInvite(): void {
  held = null;
}

/** The invite's academy (public slug), once known: brands sign-in and the invite page. */
export const inviteAcademySlug = (): string | null => academySlug;
export function setInviteAcademySlug(slug: string | null): void {
  academySlug = slug && /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(slug) ? slug : null;
}

/** No page reached from here learns the address (the Worker sends the same header). */
function askNoReferrer(doc: Document): void {
  try {
    let meta = doc.querySelector<HTMLMetaElement>('meta[name="referrer"]');
    if (!meta) {
      meta = doc.createElement("meta");
      meta.name = "referrer";
      doc.head.appendChild(meta);
    }
    meta.content = "no-referrer";
  } catch {
    // no document (tests): the Worker's header still applies
  }
}

function dropLegacyCopy(): void {
  try {
    const v = sessionStorage.getItem(KEY);
    if (v !== null && v !== "1") sessionStorage.removeItem(KEY);
    localStorage.removeItem(KEY); // older builds kept the token here
  } catch {
    // storage unavailable: nothing was stored
  }
}

/** Flag this tab: an invite is on its way (no secret in it). */
export function rememberInvite(): void {
  try {
    localStorage.removeItem(KEY);
    sessionStorage.setItem(KEY, "1");
  } catch {
    // storage unavailable: the invite page still works in this tab
  }
}

/** Whether this tab is in the middle of an invite (sign-in, sign-up, verification). */
export function pendingInvite(): boolean {
  try {
    return sessionStorage.getItem(KEY) === "1";
  } catch {
    return false;
  }
}

export function forgetInvite(): void {
  held = null;
  academySlug = null;
  try {
    sessionStorage.removeItem(KEY);
    localStorage.removeItem(KEY);
  } catch {
    // nothing to clear
  }
}
