import { randomBytes, timingSafeEqual } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";

/*
 * One-time links are never consumed by a plain GET (ACA-2199, HoE finding F-01).
 *
 * Better Auth consumes three emailed links on a GET: the magic link (`GET /magic-link/verify`: signs in,
 * 30-day session), the email-verification link (`GET /verify-email`: verifies AND, with
 * `autoSignInAfterVerification`, signs in) and the delete-account confirmation (`GET /delete-user/callback`).
 * A mail scanner, a link preview, a prefetching browser or a cross-site `<img src>` then spends the link or
 * signs a browser in. So, in the raw `/auth/*` handler and before Better Auth sees the request:
 *
 *   GET / HEAD on one of those routes   answers a small page with ONE button (nothing is read, written or
 *                                       consumed; no-store, no-referrer, no scripts);
 *   POST /auth/links/confirm            the button, or the app: only this consumes the link. It is turned into
 *                                       the original Better Auth verify request, so the cookie, the redirect
 *                                       and the bearer token behave exactly as before.
 *
 * The POST is not forgeable from another site: the page sets a `__Host-` nonce cookie and the form carries the
 * same nonce (a cross-site form can do neither); JSON bodies (the app) need `application/json`, which a
 * cross-site form cannot send without a CORS preflight; and a present `Origin` must be this host or a trusted
 * origin. Like the Ops link (`POST /auth/operator-sign-in/link`), the token rides in the page the person
 * opened, never in a log, and the page loads nothing from anywhere.
 *
 * Other GET routes that carry a token (invite preview, authority invitation lookup, pay link, share, short
 * links) only READ; they are pinned by `one-time-links.test.ts` (an inventory of every Better Auth GET route).
 */

export type LinkKind = "magic-link" | "email-verification" | "delete-user";

/** Better Auth's consuming GET routes → kind (path suffixes, as `emailRuleFor` matches them). */
export const CONSUMING_GET_ROUTES: Readonly<Record<string, LinkKind>> = {
  "/magic-link/verify": "magic-link",
  "/verify-email": "email-verification",
  "/delete-user/callback": "delete-user",
};

/** The Better Auth route a confirmed link is handed to. */
export const VERIFY_ROUTE: Readonly<Record<LinkKind, string>> = {
  "magic-link": "/auth/magic-link/verify",
  "email-verification": "/auth/verify-email",
  "delete-user": "/auth/delete-user/callback",
};

export const CONFIRM_ROUTE = "/auth/links/confirm";
export const NONCE_COOKIE = "__Host-otl";
const NONCE_TTL_SECONDS = 15 * 60;
const MAX_BODY = 8 * 1024;

/**
 * The path as Better Auth's router would read it: percent-decoded (twice, for a double-encoded slash), backslashes as
 * slashes, repeated slashes collapsed, no trailing slash, lower case. Dot segments are already resolved by the URL
 * parser (`%2e` too). A match on this form closes the trailing-slash, `//`, `%2F` and case variants of a route.
 */
export function canonicalPath(pathname: string): string {
  let p = pathname;
  for (let i = 0; i < 2; i++) {
    try {
      p = decodeURIComponent(p);
    } catch {
      break; // malformed escape: judge the text as it is
    }
  }
  return p
    .replace(/\\/g, "/")
    .replace(/\/{2,}/g, "/")
    .replace(/\/+$/, "")
    .toLowerCase();
}

export function consumingKindOf(pathname: string): LinkKind | null {
  const p = canonicalPath(pathname);
  const route = Object.keys(CONSUMING_GET_ROUTES).find((r) => p.endsWith(r));
  return route ? CONSUMING_GET_ROUTES[route]! : null;
}

type Lang = "en" | "ar" | "ru";
const WORDS: Record<LinkKind, Record<Lang, { title: string; button: string }>> = {
  "magic-link": {
    en: { title: "Sign in to Academorix", button: "Sign in" },
    ar: { title: "تسجيل الدخول إلى Academorix", button: "تسجيل الدخول" },
    ru: { title: "Вход в Academorix", button: "Войти" },
  },
  "email-verification": {
    en: { title: "Confirm your email address", button: "Confirm and sign in" },
    ar: { title: "تأكيد عنوان بريدك الإلكتروني", button: "تأكيد وتسجيل الدخول" },
    ru: { title: "Подтвердите адрес электронной почты", button: "Подтвердить и войти" },
  },
  "delete-user": {
    en: { title: "Confirm deleting your account", button: "Delete my account" },
    ar: { title: "تأكيد حذف حسابك", button: "احذف حسابي" },
    ru: { title: "Подтвердите удаление аккаунта", button: "Удалить мой аккаунт" },
  },
};
const NOTE: Record<Lang, string> = {
  en: "Press the button to finish. If you did not ask for this, close this page; nothing has happened.",
  ar: "اضغط الزر لإتمام العملية. إذا لم تطلب ذلك فأغلق هذه الصفحة؛ لم يحدث شيء.",
  ru: "Нажмите кнопку, чтобы завершить. Если вы этого не запрашивали, закройте страницу: ничего не произошло.",
};

/** en / ar / ru from `Accept-Language` (first listed wins), else en. */
export function langOf(header: string | undefined): Lang {
  for (const part of (header ?? "").split(",")) {
    const tag = part.split(";")[0]!.trim().toLowerCase().slice(0, 2);
    if (tag === "ar" || tag === "ru" || tag === "en") return tag;
  }
  return "en";
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** The confirmation page. Self-contained: no script, no external resource, system fonts, light and dark. */
export function interstitialHtml(input: {
  kind: LinkKind;
  token: string;
  callbackURL: string;
  nonce: string;
  lang: Lang;
}): string {
  const w = WORDS[input.kind][input.lang];
  const dir = input.lang === "ar" ? "rtl" : "ltr";
  return `<!doctype html>
<html lang="${input.lang}" dir="${dir}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<meta name="referrer" content="no-referrer">
<title>${esc(w.title)}</title>
<style>
:root{color-scheme:light dark;--bg:#fff;--fg:#14171a;--muted:#5b6670;--accent:#c8ff3d;--on:#14171a}
@media (prefers-color-scheme:dark){:root{--bg:#0e1113;--fg:#f2f4f5;--muted:#a3adb5}}
body{margin:0;min-height:100vh;display:grid;place-items:center;background:var(--bg);color:var(--fg);font:16px/1.5 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;padding:1rem}
main{max-width:26rem;width:100%}
h1{font-size:1.4rem;margin:0 0 .75rem}
p{color:var(--muted);margin:0 0 1.5rem}
button{font:inherit;font-weight:600;background:var(--accent);color:var(--on);border:0;border-radius:.6rem;padding:.8rem 1.4rem;cursor:pointer;width:100%}
button:focus-visible{outline:3px solid currentColor;outline-offset:2px}
</style>
</head>
<body>
<main>
<h1>${esc(w.title)}</h1>
<p>${esc(NOTE[input.lang])}</p>
<form method="post" action="${CONFIRM_ROUTE}">
<input type="hidden" name="kind" value="${input.kind}">
<input type="hidden" name="token" value="${esc(input.token)}">
<input type="hidden" name="callbackURL" value="${esc(input.callbackURL)}">
<input type="hidden" name="nonce" value="${esc(input.nonce)}">
<button type="submit">${esc(w.button)}</button>
</form>
</main>
</body>
</html>`;
}

const PAGE_HEADERS = {
  "content-type": "text/html; charset=utf-8",
  "cache-control": "no-store",
  "referrer-policy": "no-referrer",
  "x-robots-tag": "noindex",
  "x-content-type-options": "nosniff",
  // No `form-action`: browsers re-check it on every redirect of a form submission, and the confirm answers with
  // Better Auth's 302 to the callbackURL on the console or auth host, so `'self'` would spend the link and then
  // block the landing. The form's action is a fixed constant, and `form-action` does not fall back to default-src.
  "content-security-policy":
    "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'",
} as const;

const equalStrings = (a: string, b: string): boolean => {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
};

const cookieOf = (header: string | undefined, name: string): string => {
  for (const part of (header ?? "").split(";")) {
    const [k, ...v] = part.trim().split("=");
    if (k === name) return v.join("=");
  }
  return "";
};

async function readBody(req: IncomingMessage): Promise<string | null> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const c of req) {
    size += (c as Buffer).length;
    if (size > MAX_BODY) return null;
    chunks.push(c as Buffer);
  }
  return Buffer.concat(chunks).toString("utf8");
}

export interface ConfirmInput {
  kind: LinkKind;
  token: string;
  callbackURL: string;
  /** Present for a browser form; absent for a JSON caller (the app). */
  nonce: string | null;
}

/** The body of the confirm POST (form or JSON); null when it is not one we accept. */
export function parseConfirm(contentType: string | undefined, raw: string): ConfirmInput | null {
  const type = (contentType ?? "").split(";")[0]!.trim().toLowerCase();
  let f: Record<string, unknown>;
  try {
    if (type === "application/x-www-form-urlencoded")
      f = Object.fromEntries(new URLSearchParams(raw));
    else if (type === "application/json") {
      const j: unknown = JSON.parse(raw);
      if (!j || typeof j !== "object" || Array.isArray(j)) return null;
      f = j as Record<string, unknown>;
    } else return null;
  } catch {
    return null;
  }
  const kind = f.kind;
  const token = f.token;
  if (kind !== "magic-link" && kind !== "email-verification" && kind !== "delete-user") return null;
  if (typeof token !== "string" || !token || token.length > 512) return null;
  const callbackURL = typeof f.callbackURL === "string" ? f.callbackURL.slice(0, 2048) : "";
  const nonce = typeof f.nonce === "string" ? f.nonce : null;
  return { kind, token, callbackURL, nonce: type === "application/json" ? null : (nonce ?? "") };
}

/** The Better Auth URL a confirmed link becomes. */
export function verifyUrlFor(i: Pick<ConfirmInput, "kind" | "token" | "callbackURL">): string {
  const q = new URLSearchParams({ token: i.token });
  if (i.callbackURL) q.set("callbackURL", i.callbackURL);
  return `${VERIFY_ROUTE[i.kind]}?${q.toString()}`;
}

const json = (resp: ServerResponse, status: number, body: unknown) => {
  resp.writeHead(status, { "content-type": "application/json", "cache-control": "no-store" });
  resp.end(JSON.stringify(body));
};

/**
 * Turn the request into another one in place. Encore's raw request (`encore.dev/api/node_http.ts` RawRequest)
 * exposes `method` and `headers` as getters with no setter, so assigning them throws (a 500 on every confirm).
 * Own properties shadow those getters for everything that reads the request afterwards (the checks in api.ts,
 * Better Auth's node handler, and RawRequest's own `rawHeaders` / `headersDistinct`, which read `this.headers`).
 */
export function replaceRequest(
  req: IncomingMessage,
  next: { method: string; url: string; headers: IncomingMessage["headers"] },
): void {
  for (const [key, value] of Object.entries(next))
    Object.defineProperty(req, key, {
      value,
      writable: true,
      configurable: true,
      enumerable: true,
    });
}

/**
 * The raw `/auth/*` handler's first step. true = answered here (a page, a refusal): stop. false = carry on
 * with Better Auth; a confirmed POST has been rewritten into the original verify GET.
 */
export async function handleOneTimeLink(
  req: IncomingMessage,
  resp: ServerResponse,
  opts: { isTrustedOrigin: (origin: string) => boolean },
): Promise<boolean> {
  const url = new URL(req.url ?? "", "http://x");
  const method = (req.method ?? "GET").toUpperCase();

  if (method === "POST" && canonicalPath(url.pathname) === CONFIRM_ROUTE) {
    const origin = [req.headers.origin].flat()[0];
    const host = req.headers.host;
    // `Origin: null` is what a real browser sends with the page's own form: the page is `no-referrer`, and under
    // that policy a POST's origin is serialised as "null" (Fetch, "append a request Origin header"). So an opaque
    // origin is allowed for the browser form only, where the `__Host-` SameSite=Strict nonce cookie is what proves
    // the page; a JSON (nonce-less) confirm with an opaque origin is refused below.
    const opaque = origin === "null";
    if (
      origin &&
      !opaque &&
      !opts.isTrustedOrigin(origin) &&
      !(host && origin.endsWith(`//${host}`))
    ) {
      json(resp, 403, { code: "permission_denied", message: "origin not allowed" });
      return true;
    }
    const raw = await readBody(req);
    const input = raw === null ? null : parseConfirm([req.headers["content-type"]].flat()[0], raw);
    if (!input) {
      json(resp, 400, { code: "invalid_argument", message: "invalid request" });
      return true;
    }
    if (opaque && input.nonce === null) {
      json(resp, 403, { code: "permission_denied", message: "origin not allowed" });
      return true;
    }
    if (input.nonce !== null) {
      const held = cookieOf(req.headers.cookie, NONCE_COOKIE);
      if (!held || !input.nonce || !equalStrings(held, input.nonce)) {
        json(resp, 403, {
          code: "permission_denied",
          message: "this page expired: open the link in your email again",
        });
        return true;
      }
    }
    // Hand the original verify request to Better Auth: the response, cookies and bearer are its own.
    // Replayed as the top-level GET the emailed link was: no body headers, and no Origin or Referer (a link
    // opened from an email carries neither; the page's opaque `Origin: null` would otherwise read as "a page
    // hiding its origin" to the checks after this one).
    const headers = { ...req.headers };
    for (const h of ["content-type", "content-length", "origin", "referer"]) delete headers[h];
    replaceRequest(req, { method: "GET", url: verifyUrlFor(input), headers });
    return false;
  }

  // Any other method on a consuming route (POST, PUT, ...) is refused here, whatever Better Auth would do with it.
  if (method !== "GET" && method !== "HEAD" && consumingKindOf(url.pathname)) {
    resp.writeHead(405, { allow: "GET, HEAD", "cache-control": "no-store" });
    resp.end();
    return true;
  }

  if ((method === "GET" || method === "HEAD") && consumingKindOf(url.pathname)) {
    const kind = consumingKindOf(url.pathname)!;
    const token = url.searchParams.get("token") ?? "";
    // No token: nothing to consume; Better Auth answers its own invalid-token response.
    if (!token) return false;
    const nonce = randomBytes(24).toString("base64url");
    resp.writeHead(200, {
      ...PAGE_HEADERS,
      "set-cookie": `${NONCE_COOKIE}=${nonce}; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=${NONCE_TTL_SECONDS}`,
    });
    if (method === "HEAD") resp.end();
    else
      resp.end(
        interstitialHtml({
          kind,
          token,
          callbackURL: url.searchParams.get("callbackURL") ?? "",
          nonce,
          lang: langOf([req.headers["accept-language"]].flat()[0]),
        }),
      );
    return true;
  }
  return false;
}
