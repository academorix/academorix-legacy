import { SITE_ACCESS_VALUE, readCappedBody, withAccessCookie } from "./edge-request.function.ts";

/*
 * A password-mode academy site at the edge (Website → Visibility; marketing site-visibility.ts).
 * Pure (its only import is src/functions/edge-request.function.ts, which holds the cookie itself with every other
 * credential rule), so the Worker entry and scripts/__tests__/site-visibility.test.mjs load it directly.
 *
 *   POST /~site-access    the holding page's password form. The Worker (never the app) sends the
 *                         password to the API's `POST /sites/access` with the visitor's edge address
 *                         and our proof; a right password answers a signed access value, which the
 *                         Worker keeps in ONE cookie for this host (`__Host-`, HttpOnly, Secure,
 *                         SameSite=Lax, 7 days) and answers 303 to the page the visitor was on. A
 *                         wrong one, too many tries or an API it can't reach answer 303 back with
 *                         `?access=wrong|wait|off`. The password is never logged, kept or echoed.
 *   every other request   the Worker drops the visitor's Cookie as always (edge-request.ts); only
 *                         the access value of THIS cookie travels on, in an internal header the
 *                         Worker sets itself (`x-academorix-site-access`, a visitor-sent copy is
 *                         removed first). The app forwards it to the API, which checks the signature,
 *                         the expiry and the academy on every read: the Worker and the app decide
 *                         nothing about who may see the site.
 *
 * A password-mode site is preview protection, not a security boundary: a website carries no child
 * data. This is the one answer of an academy site that sets a cookie (security-headers.mjs keeps
 * every other answer free of Set-Cookie).
 */

export {
  SITE_ACCESS_COOKIE,
  SITE_ACCESS_HEADER,
  SITE_ACCESS_VALUE,
  accessCookieOf,
  accessSetCookie,
  withSiteAccess,
} from "./edge-request.function.ts";

/**
 * The header the app's API calls carry for a password-mode site's visitor: their access value from
 * the internal header the Worker set (`raw`), well formed only, as `X-Site-Access`; else nothing.
 * The pictures' and files' routes (`/~img`, `/~dl`) forward it like a page does, so a visitor the
 * API lets in loads them and anyone else gets the same miss as for a page.
 */
export function siteAccessHeaders(raw: string | null | undefined): Record<string, string> {
  const v = raw?.trim();
  return v && SITE_ACCESS_VALUE.test(v) ? { "X-Site-Access": v } : {};
}

/** The form's address (no language prefix: the form carries the page to go back to). */
export const SITE_ACCESS_PATH = "/~site-access";

/**
 * The longest form body the Worker reads (a password is at most 128 characters): counted as it
 * streams, so a chunked body with no length is held to it too (`readCappedBody`).
 */
export const MAX_FORM_BYTES = 4096;

/** The outcomes of `POST /sites/access` (domain SiteAccessOutcome). */
type Outcome = "ok" | "wrong" | "rate_limited" | "not_protected";

const isOutcome = (v: unknown): v is Outcome =>
  v === "ok" || v === "wrong" || v === "rate_limited" || v === "not_protected";

/** What the holding page reads from `?access=` after a refused try. */
export type AccessNotice = "wrong" | "wait" | "off";

export const isAccessNotice = (v: unknown): v is AccessNotice =>
  v === "wrong" || v === "wait" || v === "off";

/**
 * Where to send the visitor back: a path on this host only (starts with one `/`, no backslash, no
 * scheme, not the form's own address), at most 300 characters; anything else is the home page.
 */
export function safeNext(raw: unknown): string {
  if (typeof raw !== "string" || raw.length > 300) return "/";
  if (!raw.startsWith("/") || raw.startsWith("//") || /[\\\s]/.test(raw)) return "/";
  try {
    const u = new URL(raw, "https://site.invalid");
    if (u.origin !== "https://site.invalid") return "/";
    if (u.pathname === SITE_ACCESS_PATH) return "/";
    u.searchParams.delete("access");
    const q = u.searchParams.toString();
    return `${u.pathname}${q ? `?${q}` : ""}`;
  } catch {
    return "/";
  }
}

/** `next` with the refused try's notice in its query. */
export function withNotice(next: string, notice: AccessNotice): string {
  const u = new URL(next, "https://site.invalid");
  u.searchParams.set("access", notice);
  return `${u.pathname}?${u.searchParams.toString()}`;
}

/** The notice for an outcome that is not `ok` (the API's `not_protected` goes back plainly). */
const noticeOf = (o: Outcome | null): AccessNotice | null =>
  o === "wrong" ? "wrong" : o === "rate_limited" ? "wait" : o === "not_protected" ? null : "off";

const redirect = (to: string): Response =>
  new Response(null, {
    status: 303,
    headers: { Location: to, "Cache-Control": "private, no-store" },
  });

export interface AccessEnv {
  ACADEMORIX_API_URL?: string;
  EDGE_WORKER_SHARED_SECRET?: string;
}

/** True for the form's own address, whatever the method (the Worker answers it alone). */
export const isSiteAccessPath = (pathname: string): boolean =>
  pathname.replace(/\/+$/, "") === SITE_ACCESS_PATH;

/**
 * Answer the holding page's password form (see the header). `fetchImpl` is the Worker's fetch
 * (the tests pass a stand-in API). Only a same-origin POST is read; nothing is logged.
 */
export async function handleSiteAccess(
  request: Request,
  env: AccessEnv,
  fetchImpl: typeof fetch = fetch,
): Promise<Response> {
  if (request.method !== "POST")
    return new Response(null, { status: 405, headers: { Allow: "POST" } });
  const url = new URL(request.url);
  // A form posted from another site is refused (the browser names the page's origin).
  const origin = request.headers.get("origin");
  if (origin && origin !== url.origin) return new Response(null, { status: 403 });
  // Counted while it streams: a declared length over the cap, and a chunked body that grows past
  // it, are both refused before the form is parsed.
  const bytes = await readCappedBody(request, MAX_FORM_BYTES).catch(() => null);
  if (!bytes) return new Response(null, { status: 413, headers: { "Cache-Control": "no-store" } });
  let form: FormData;
  try {
    form = await new Response(bytes, {
      headers: { "content-type": request.headers.get("content-type") ?? "" },
    }).formData();
  } catch {
    return redirect("/");
  }
  const next = safeNext(form.get("next"));
  const password = form.get("password");
  if (typeof password !== "string" || password.length === 0 || password.length > 512)
    return redirect(withNotice(next, "wrong"));
  const api = env.ACADEMORIX_API_URL?.replace(/\/+$/, "");
  if (!api) return redirect(withNotice(next, "off"));
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  const ip = request.headers.get("cf-connecting-ip")?.trim();
  const proof = env.EDGE_WORKER_SHARED_SECRET;
  if (ip && proof) {
    headers["X-Forwarded-For"] = ip;
    headers["X-Academorix-Edge-Proof"] = proof;
  }
  let outcome: Outcome | null = null;
  let token: string | null = null;
  let maxAge = 0;
  try {
    const res = await fetchImpl(`${api}/sites/access`, {
      method: "POST",
      headers,
      body: JSON.stringify({ host: url.hostname, password }),
      // A redirect must never carry the proof header (or the password) to another host.
      redirect: "manual",
    });
    if (res.ok) {
      const body: unknown = await res.json();
      if (typeof body === "object" && body !== null) {
        if ("outcome" in body && isOutcome(body.outcome)) outcome = body.outcome;
        if ("token" in body && typeof body.token === "string") token = body.token;
        if ("maxAgeSeconds" in body && typeof body.maxAgeSeconds === "number")
          maxAge = body.maxAgeSeconds;
      }
    }
  } catch {
    outcome = null;
  }
  if (outcome === "ok" && token && SITE_ACCESS_VALUE.test(token) && maxAge > 0)
    return withAccessCookie(redirect(next), token, maxAge);
  const notice = noticeOf(outcome);
  return redirect(notice ? withNotice(next, notice) : next);
}
