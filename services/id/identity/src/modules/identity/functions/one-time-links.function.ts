import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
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
 *                                       consumed; no-store, no-referrer, one hashed script, ACA-2952);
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
 * ACA-2233 (the CTO's second read):
 *   - the nonce cookie is per link (`nonceCookieFor`: its name carries a hash of the token), so a second emailed
 *     link opened in another tab never breaks the first tab's button;
 *   - a magic link a browser asked for works only in THAT browser (one-time-link-browser.ts): a full-browser
 *     scanner that loads the page and presses the button gets "open it where you asked" and consumes nothing;
 *   - a magic link that is already spent or out of date, confirmed with no callbackURL, is answered here (Better
 *     Auth would redirect to the API root, and the app would read that page as data and show the wrong words);
 *   - a consuming route is matched exactly after the base path, so another plugin's `/x/verify-email` is not one.
 *
 * Other GET routes that carry a token (invite preview, authority invitation lookup, pay link, share, short
 * links) only READ; they are pinned by `one-time-links.test.ts` (an inventory of every Better Auth GET route).
 *
 * ACA-2952 (no code, token or secret in a URL path or query): the emailed link carries the token in the
 * FRAGMENT (`/auth/verify-email?callbackURL=…#token=…`; mailer.ts `sendAuthEmail` writes every account
 * email's link that way), so it never reaches a server log, a proxy, Page Shield or a `Referer`:
 *
 *   GET with no token in the query      the page; its one hashed inline script reads the fragment, takes it
 *                                       out of the address (`replaceState`) and fills the form's token. The
 *                                       nonce cookie is per PAGE (a random id the form carries), since the
 *                                       server never sees the token here;
 *   GET with `?token=` (an old email)   ONE redirect to the fragment form, `no-store`, `no-referrer`; the
 *                                       value is never logged;
 *   GET /auth/reset-password/<token>    Better Auth's built-in reset redirect, which would answer the token in
 *                                       a `Location` query: one redirect to the console's reset page with the
 *                                       token in the fragment instead (`resetPage`).
 */

export type LinkKind = "magic-link" | "email-verification" | "delete-user";

/** Better Auth's base path (`ACADEMORIX_AUTH_SERVER.basePath`, pinned by a test). */
export const AUTH_BASE_PATH = "/auth";

/** Better Auth's consuming GET routes (relative to the base path) → kind. */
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
/** The page's nonce cookie: this prefix and a hash of the link's token (`nonceCookieFor`). */
export const NONCE_COOKIE = "__Host-otl";
const NONCE_TTL_SECONDS = 15 * 60;

/**
 * The nonce cookie of ONE link: each link's page has its own, so opening a second emailed link (in another tab, or
 * after asking again) never replaces the first page's nonce. Sixteen hex characters of the token's SHA-256: enough to
 * keep links apart, nothing to rebuild the token from.
 */
export const nonceCookieFor = (token: string): string =>
  `${NONCE_COOKIE}-${createHash("sha256").update(token).digest("hex").slice(0, 16)}`;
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

/**
 * The kind of a consuming route, matched EXACTLY after the base path on the canonical form (ACA-2233 item 3): a suffix
 * match would also take another plugin's route that merely ends the same way (`/email-otp/verify-email`).
 */
export function consumingKindOf(pathname: string): LinkKind | null {
  const p = canonicalPath(pathname);
  for (const [route, kind] of Object.entries(CONSUMING_GET_ROUTES))
    if (p === `${AUTH_BASE_PATH}${route}`) return kind;
  return null;
}

type Lang = "en" | "ar" | "ru";
const WORDS: Record<LinkKind, Record<Lang, { title: string; button: string }>> = {
  "magic-link": {
    en: { title: "Sign in to Academorix", button: "Sign in" },
    ar: { title: "تسجيل الدخول إلى أكاديموريكس", button: "تسجيل الدخول" },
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

/** The two answers a confirm can get instead of going on (ACA-2233): another browser, a spent link. */
export type Notice = "other-browser" | "spent";
const NOTICES: Record<Notice, Record<Lang, { title: string; note: string }>> = {
  "other-browser": {
    en: {
      title: "Open this link where you asked for it",
      note: "This sign-in link works only in the browser where it was requested. Open it there; if the email has a code, you can type it in that tab instead. Nothing has happened here.",
    },
    ar: {
      title: "افتح هذا الرابط حيث طلبته",
      note: "يعمل رابط تسجيل الدخول هذا فقط في المتصفح الذي طُلب منه. افتحه هناك، وإذا احتوى البريد على رمز فيمكنك كتابته في تلك النافذة بدلًا من ذلك. لم يحدث شيء هنا.",
    },
    ru: {
      title: "Откройте ссылку там, где вы её запросили",
      note: "Эта ссылка для входа работает только в браузере, в котором её запросили. Откройте её там; если в письме есть код, его можно ввести в той вкладке. Здесь ничего не произошло.",
    },
  },
  spent: {
    en: {
      title: "This link can't be used again",
      note: "It has already been used or has expired. Ask for a new sign-in link.",
    },
    ar: {
      title: "لا يمكن استخدام هذا الرابط مرة أخرى",
      note: "استُخدم هذا الرابط من قبل أو انتهت صلاحيته. اطلب رابط تسجيل دخول جديدًا.",
    },
    ru: {
      title: "Эту ссылку нельзя использовать снова",
      note: "Она уже использована или срок её действия истёк. Запросите новую ссылку для входа.",
    },
  },
};

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** A notice page in the confirmation page's look: a title and a note, no button. */
export function noticeHtml(notice: Notice, lang: Lang): string {
  const w = NOTICES[notice][lang];
  return pageHtml(lang, w.title, `<p>${esc(w.note)}</p>`);
}

/**
 * The page's only script (ACA-2952): reads the token from the fragment, takes the fragment out of the address
 * bar at once (the history never keeps it) and puts the token in the form. With no token the button stays off.
 * Allowed by its hash only (`FRAGMENT_SCRIPT_HASH`), so the page still runs nothing else.
 */
export const FRAGMENT_SCRIPT =
  '(function(){var h=new URLSearchParams(location.hash.slice(1));var t=h.get("token")||"";' +
  'try{history.replaceState(null,"",location.pathname+location.search)}catch(e){}' +
  'var f=document.getElementById("otl-token");var b=document.getElementById("otl-go");' +
  "if(f)f.value=t;if(b&&!t)b.disabled=true;})();";
export const FRAGMENT_SCRIPT_HASH = `sha256-${createHash("sha256").update(FRAGMENT_SCRIPT).digest("base64")}`;

/**
 * The confirmation page. Self-contained: no external resource, system fonts, light and dark. The token is
 * never in the page the server sends: the fragment script puts it in the form (ACA-2952). `page` names this
 * page's nonce cookie (`nonceCookieFor(page)`).
 */
export function interstitialHtml(input: {
  kind: LinkKind;
  callbackURL: string;
  page: string;
  nonce: string;
  lang: Lang;
}): string {
  const w = WORDS[input.kind][input.lang];
  return pageHtml(
    input.lang,
    w.title,
    `<p>${esc(NOTE[input.lang])}</p>
<form method="post" action="${CONFIRM_ROUTE}">
<input type="hidden" name="kind" value="${input.kind}">
<input type="hidden" name="token" id="otl-token" value="">
<input type="hidden" name="callbackURL" value="${esc(input.callbackURL)}">
<input type="hidden" name="page" value="${esc(input.page)}">
<input type="hidden" name="nonce" value="${esc(input.nonce)}">
<button type="submit" id="otl-go">${esc(w.button)}</button>
</form>
<script>${FRAGMENT_SCRIPT}</script>`,
  );
}

function pageHtml(lang: Lang, title: string, body: string): string {
  const dir = lang === "ar" ? "rtl" : "ltr";
  return `<!doctype html>
<html lang="${lang}" dir="${dir}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<meta name="referrer" content="no-referrer">
<title>${esc(title)}</title>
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
<h1>${esc(title)}</h1>
${body}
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

/** The confirmation page's headers: the notice page's, plus its one script by hash (ACA-2952). */
const INTERSTITIAL_HEADERS = {
  ...PAGE_HEADERS,
  "content-security-policy": `${PAGE_HEADERS["content-security-policy"]}; script-src '${FRAGMENT_SCRIPT_HASH}'`,
} as const;

/** The headers of the one redirect an old link (the token in its query or path) gets (ACA-2952). */
const LEGACY_REDIRECT_HEADERS = {
  "cache-control": "no-store",
  "referrer-policy": "no-referrer",
  "x-robots-tag": "noindex",
} as const;

/**
 * The old link's fragment form: the same path and query with `token` moved to the fragment. Pure; relative.
 * Built here, not by URL parsing of a logged value: the caller answers it and logs nothing.
 */
export function fragmentFormOf(pathname: string, search: string): string {
  const q = new URLSearchParams(search);
  const token = q.get("token") ?? "";
  q.delete("token");
  const rest = q.toString();
  return `${pathname}${rest ? `?${rest}` : ""}#${new URLSearchParams({ token }).toString()}`;
}

/** Better Auth's built-in reset redirect: `/auth/reset-password/<token>` (ACA-2952 audit row 4). */
const RESET_REDIRECT = /^\/auth\/reset-password\/([^/]+)$/;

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
  /** The page id whose nonce cookie the form proves (ACA-2952); null on a page from before it (per token). */
  page: string | null;
}

/** A page id: 24 random bytes, base64url. */
const PAGE_ID = /^[\w-]{32}$/;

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
  const page = typeof f.page === "string" && PAGE_ID.test(f.page) ? f.page : null;
  return {
    kind,
    token,
    callbackURL,
    nonce: type === "application/json" ? null : (nonce ?? ""),
    page: type === "application/json" ? null : page,
  };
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
 * Own properties shadow those getters for everything that reads the request afterwards (the checks in api.ts and
 * Better Auth's node handler).
 *
 * The derived views are replaced too (ACA-2233 item 5): RawRequest CACHES `rawHeaders` and `headersDistinct` in
 * `_rawHeaders` / `_headersDistinct` the first time they are read, so anything that read them before this point would
 * keep seeing the old set (with `Origin`); a plain Node request keeps `rawHeaders` as data. Own `rawHeaders` and
 * `headersDistinct` built from the new headers shadow both, whatever was read before.
 */
export function replaceRequest(
  req: IncomingMessage,
  next: { method: string; url: string; headers: IncomingMessage["headers"] },
): void {
  const entries = Object.entries(next.headers).filter(([, v]) => v !== undefined) as [
    string,
    string | string[],
  ][];
  const rawHeaders = entries.flatMap(([k, v]) =>
    Array.isArray(v) ? v.flatMap((x) => [k, x]) : [k, String(v)],
  );
  const headersDistinct = Object.fromEntries(
    entries.map(([k, v]) => [k, Array.isArray(v) ? [...v] : [String(v)]]),
  );
  for (const [key, value] of Object.entries({ ...next, rawHeaders, headersDistinct }))
    Object.defineProperty(req, key, {
      value,
      writable: true,
      configurable: true,
      enumerable: true,
    });
}

/** Where a confirm for a magic link comes from (one-time-link-browser.ts). */
export type LinkBrowser = "unbound" | "this" | "other";

/** What the guard asks the store about a magic link (one-time-link-browser.ts `linkChecks`; stubs in unit tests). */
export interface LinkChecks {
  /** "unbound" when no browser asked for the link, "this" when the request carries that browser's cookie, else "other". */
  browserOf(token: string, cookieHeader: string | undefined): Promise<LinkBrowser>;
  /** Whether the link is still unused and in date. */
  isLive(token: string): Promise<boolean>;
}

/** A refusal: a page for the browser form, JSON for the app. */
function refuse(
  resp: ServerResponse,
  input: ConfirmInput,
  status: number,
  notice: Notice,
  lang: Lang,
  body: { code: string; message: string },
): true {
  if (input.nonce === null) json(resp, status, body);
  else {
    resp.writeHead(status, PAGE_HEADERS);
    resp.end(noticeHtml(notice, lang));
  }
  return true;
}

/**
 * The raw `/auth/*` handler's first step. true = answered here (a page, a refusal): stop. false = carry on
 * with Better Auth; a confirmed POST has been rewritten into the original verify GET.
 */
export async function handleOneTimeLink(
  req: IncomingMessage,
  resp: ServerResponse,
  opts: {
    isTrustedOrigin: (origin: string) => boolean;
    links: LinkChecks;
    /** The console's reset-password page (ACA-2952): where Better Auth's built-in reset redirect goes. */
    resetPage?: () => string;
  },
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
      // The page's own cookie (ACA-2952: per page id); a page served before it named the cookie by the token.
      const held = cookieOf(req.headers.cookie, nonceCookieFor(input.page ?? input.token));
      if (!held || !input.nonce || !equalStrings(held, input.nonce)) {
        json(resp, 403, {
          code: "permission_denied",
          message: "this page expired: open the link in your email again",
        });
        return true;
      }
    }
    if (input.kind === "magic-link") {
      const lang = langOf([req.headers["accept-language"]].flat()[0]);
      // ACA-2233 item 1: a link a browser asked for is confirmed only by that browser (one-time-link-browser.ts).
      if ((await opts.links.browserOf(input.token, req.headers.cookie)) === "other")
        return refuse(resp, input, 403, "other-browser", lang, {
          code: "permission_denied",
          message: "this link works only in the browser where it was requested",
        });
      // ACA-2233 item 6: with no callbackURL Better Auth answers a spent link with a redirect to the API root, which
      // the app would read as data ("unauthenticated", wrong words). Answer it here, in Better Auth's own code.
      if (!input.callbackURL && !(await opts.links.isLive(input.token)))
        return refuse(resp, input, 400, "spent", lang, {
          code: "INVALID_TOKEN",
          message: "this link has already been used or has expired: ask for a new one",
        });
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
    // ACA-2952: an old email's link (`?token=`) gets ONE redirect to the fragment form; nothing is logged.
    if (url.searchParams.has("token")) {
      resp.writeHead(302, {
        ...LEGACY_REDIRECT_HEADERS,
        location: fragmentFormOf(url.pathname, url.search),
      });
      resp.end();
      return true;
    }
    const page = randomBytes(24).toString("base64url");
    const nonce = randomBytes(24).toString("base64url");
    resp.writeHead(200, {
      ...INTERSTITIAL_HEADERS,
      "set-cookie": `${nonceCookieFor(page)}=${nonce}; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=${NONCE_TTL_SECONDS}`,
    });
    if (method === "HEAD") resp.end();
    else
      resp.end(
        interstitialHtml({
          kind,
          callbackURL: url.searchParams.get("callbackURL") ?? "",
          page,
          nonce,
          lang: langOf([req.headers["accept-language"]].flat()[0]),
        }),
      );
    return true;
  }

  // ACA-2952 audit row 4: Better Auth's own `GET /reset-password/<token>` answers the token in a redirect's
  // query. Our email never uses it; anyone who does gets the console's reset page with the token in the fragment.
  const reset =
    (method === "GET" || method === "HEAD") && RESET_REDIRECT.exec(canonicalPath(url.pathname));
  if (reset && opts.resetPage) {
    const token = url.pathname.split("/").pop() ?? "";
    let page: URL;
    try {
      page = new URL(opts.resetPage());
    } catch {
      return false;
    }
    page.search = "";
    page.hash = new URLSearchParams({ token: decodeSafe(token) }).toString();
    resp.writeHead(302, { ...LEGACY_REDIRECT_HEADERS, location: page.toString() });
    resp.end();
    return true;
  }
  return false;
}

function decodeSafe(s: string): string {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}
