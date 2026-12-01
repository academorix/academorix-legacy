import type { BootstrapConfig, Cached } from "@academorix/api";

/*
 * A staff invite being opened (ACA-2144). The emailed link `/invite/accept#code=<code>` (ACA-2952: the
 * code in the fragment, never the path or query; the Worker answers an older email's `/i/<code>` or
 * `/invite/accept?token=…` with one no-store redirect to the fragment form) is read ONCE, at boot, by `captureInviteLink` (lib/invite-capture.ts,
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
 *
 * The brand (ACA-2145 under ACA-2144's rule): the exchange answers the academy's PUBLIC slug, and
 * the auth pages brand by it as a workspace hint (lib/auth-branding.ts). The slug is kept in this
 * tab's sessionStorage beside the flag, so a reload on sign-in or sign-up keeps the academy's
 * brand. A slug is public (it is the academy's own address); the invite itself never is stored.
 */

/** Where the invite is shown, with nothing after the path. */
export const INVITE_PATH = "/invite/accept";

/** What the emailed link carried: the short code, or an older email's long token. */
export type HeldInvite = { code: string } | { token: string };

const KEY = "academorix.console.invite";
/** The inviting academy's public slug, for this tab's invite journey only. */
const SLUG_KEY = "academorix.console.invite.academy";
const SLUG = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
/** `/i/K7QM-4XPA`: the code's shape only (the server checks it). */
const CODE_LINK = /^\/i\/([0-9A-Za-z-]{4,16})\/?$/;
/** An older email's token (`<tenant id>.<random>`); anything else is ignored. */
const TOKEN = /^[\w.~-]{8,200}$/;

let held: HeldInvite | null = null;
let academySlug: string | null = null;

/** The code's shape in the fragment (`#code=K7QM-4XPA`). */
const CODE = /^[0-9A-Za-z-]{4,16}$/;

/**
 * The invite in an address (path + query + fragment), or null. Pure: tested without a browser. The
 * fragment form is the one emails carry (ACA-2952); the path and query forms are older links that
 * reached the page without the Worker's redirect (a local dev server).
 */
export function inviteFromLocation(pathname: string, search: string, hash = ""): HeldInvite | null {
  const code = CODE_LINK.exec(pathname)?.[1];
  if (code) return { code };
  if (pathname.replace(/\/+$/, "") !== INVITE_PATH) return null;
  const frag = new URLSearchParams(hash.startsWith("#") ? hash.slice(1) : hash);
  const fragCode = frag.get("code");
  if (fragCode && CODE.test(fragCode)) return { code: fragCode };
  const token = frag.get("token") ?? new URLSearchParams(search).get("token");
  return token && TOKEN.test(token) ? { token } : null;
}

interface BootWindow {
  location: { pathname: string; search: string; hash?: string };
  history: { replaceState(data: unknown, unused: string, url: string): void };
  document?: Document;
}

/**
 * Boot: take the invite out of the address bar and hold it in memory. A no-op on any other page.
 * `replaceState` with no state drops the query, the hash and any router state at once.
 */
export function captureInviteLink(w: BootWindow): boolean {
  const found = inviteFromLocation(w.location.pathname, w.location.search, w.location.hash ?? "");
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
export function inviteAcademySlug(): string | null {
  if (academySlug) return academySlug;
  if (!pendingInvite()) return null;
  try {
    const v = sessionStorage.getItem(SLUG_KEY);
    return v && SLUG.test(v) ? v : null;
  } catch {
    return null;
  }
}
export function setInviteAcademySlug(slug: string | null): void {
  academySlug = slug && SLUG.test(slug) ? slug : null;
  try {
    if (academySlug) sessionStorage.setItem(SLUG_KEY, academySlug);
    else sessionStorage.removeItem(SLUG_KEY);
  } catch {
    // storage unavailable: memory still brands this page
  }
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
    sessionStorage.removeItem(SLUG_KEY);
    localStorage.removeItem(KEY);
  } catch {
    // nothing to clear
  }
}

/**
 * ACA-2145: the stored Bootstrap Config answered some other request's hint (a sign-in page with
 * none, another invite), so its academy is never this invite's. Seeding the invite's query with
 * it named no academy ("You're invited to an academy") and painted Academorix colours for a
 * minute. Under an invite hint the cache seeds everything but the academy, already stale, so the
 * query asks the server at once; and an invite's academy is never stored for the next page.
 */
export function bootstrapSeed(
  cached: Cached<BootstrapConfig> | null,
  invite: boolean,
): Cached<BootstrapConfig> | null {
  if (!cached || !invite) return cached;
  return { payload: { ...cached.payload, academy: null }, storedAt: 0 };
}
