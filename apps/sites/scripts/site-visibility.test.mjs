/**
 * Website visibility at the edge (Website → Visibility; the API side is marketing
 * site-visibility.test.ts): the password form's Worker route (the API decides, the Worker only keeps
 * the signed value in one cookie), the access value's way to the app (never the visitor's other
 * cookies), and the holding modes' closed robots.txt, empty sitemap, closed llms.txt and noindex.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { withoutCredentials } from "../lib/edge-request.ts";
import { robotsFile, siteOpen } from "../lib/seo.ts";
import {
  SITE_ACCESS_COOKIE,
  SITE_ACCESS_HEADER,
  SITE_ACCESS_PATH,
  accessCookieOf,
  accessSetCookie,
  handleSiteAccess,
  isAccessNotice,
  isSiteAccessPath,
  safeNext,
  withNotice,
  withSiteAccess,
} from "../lib/site-access.ts";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (...p) => readFileSync(join(root, ...p), "utf8");

const HOST = "https://falcons.academorix.site";
const VALUE = `${Math.floor(Date.now() / 1000) + 3600}.${"a".repeat(43)}`;
const SESSION = "__Secure-academorix.session_token=console-session";

test("the access value is read from the site's one cookie, and only when well formed", () => {
  assert.equal(accessCookieOf(`${SITE_ACCESS_COOKIE}=${VALUE}`), VALUE);
  assert.equal(accessCookieOf(`${SESSION}; ${SITE_ACCESS_COOKIE}=${VALUE}; theme=dark`), VALUE);
  for (const bad of [
    null,
    "",
    SESSION,
    `${SITE_ACCESS_COOKIE}=`,
    `${SITE_ACCESS_COOKIE}=not-a-value`,
    `${SITE_ACCESS_COOKIE}=${VALUE}x`,
    `amx-site-access=${VALUE}`,
  ])
    assert.equal(accessCookieOf(bad), null, String(bad));
});

test("only the access value travels on to the app; every other credential is dropped", () => {
  const visit = new Request(`${HOST}/programmes`, {
    headers: {
      cookie: `${SESSION}; ${SITE_ACCESS_COOKIE}=${VALUE}`,
      authorization: "Bearer visitor",
    },
  });
  const app = withoutCredentials(withSiteAccess(visit));
  assert.equal(app.headers.get(SITE_ACCESS_HEADER), VALUE);
  assert.equal(app.headers.has("cookie"), false);
  assert.equal(app.headers.has("authorization"), false);
});

test("a visitor can not send the internal header themselves", () => {
  const forged = new Request(`${HOST}/`, { headers: { [SITE_ACCESS_HEADER]: VALUE } });
  assert.equal(withSiteAccess(forged).headers.has(SITE_ACCESS_HEADER), false);
  const swapped = new Request(`${HOST}/`, {
    headers: {
      [SITE_ACCESS_HEADER]: `${Math.floor(Date.now() / 1000) + 60}.${"b".repeat(43)}`,
      cookie: `${SITE_ACCESS_COOKIE}=${VALUE}`,
    },
  });
  assert.equal(withSiteAccess(swapped).headers.get(SITE_ACCESS_HEADER), VALUE);
  const plain = new Request(`${HOST}/`);
  assert.equal(withSiteAccess(plain), plain);
});

test("the cookie is this host's only, unreadable by script, sent on top-level visits, at most 7 days", () => {
  const c = accessSetCookie(VALUE, 168 * 3600);
  assert.match(c, new RegExp(`^${SITE_ACCESS_COOKIE}=${VALUE.replace(".", "\\.")};`));
  for (const part of ["Path=/", "HttpOnly", "Secure", "SameSite=Lax", "Max-Age=604800"])
    assert.ok(c.includes(part), part);
  assert.equal(/domain=/i.test(c), false);
  assert.ok(SITE_ACCESS_COOKIE.startsWith("__Host-"));
  assert.ok(accessSetCookie(VALUE, 10 * 24 * 3600).includes("Max-Age=604800"));
});

test("the way back is a path on this host only", () => {
  assert.equal(safeNext("/ar/programmes?sport=football"), "/ar/programmes?sport=football");
  assert.equal(safeNext("/?access=wrong"), "/");
  for (const bad of [
    "//evil.example/",
    "https://evil.example/",
    "/\\evil.example",
    "javascript:alert(1)",
    " /",
    SITE_ACCESS_PATH,
    "x".repeat(400),
    null,
    42,
  ])
    assert.equal(safeNext(bad), "/", String(bad));
  assert.equal(withNotice("/ru", "wait"), "/ru?access=wait");
  assert.equal(isAccessNotice("wrong"), true);
  assert.equal(isAccessNotice("other"), false);
  assert.equal(isSiteAccessPath("/~site-access"), true);
  assert.equal(isSiteAccessPath("/~site-access/"), true);
  assert.equal(isSiteAccessPath("/ar/~site-access"), false);
});

/** A password post as the holding page's form sends it. */
const post = (fields, headers = {}) =>
  new Request(`${HOST}${SITE_ACCESS_PATH}`, {
    method: "POST",
    headers: {
      "content-type": "application/x-www-form-urlencoded",
      origin: HOST,
      "cf-connecting-ip": "203.0.113.7",
      cookie: SESSION,
      ...headers,
    },
    body: new URLSearchParams(fields).toString(),
  });

/** A stand-in API: records what reached it and answers `answer`. */
function api(answer, status = 200) {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url: String(url), init });
    return new Response(JSON.stringify(answer), {
      status,
      headers: { "content-type": "application/json" },
    });
  };
  return { calls, fetchImpl };
}

const ENV = {
  ACADEMORIX_API_URL: "https://api.example.test",
  EDGE_WORKER_SHARED_SECRET: "p".repeat(40),
};

test("a right password: the API's signed value goes into the cookie and the visitor goes back", async () => {
  const { calls, fetchImpl } = api({ outcome: "ok", token: VALUE, maxAgeSeconds: 604800 });
  const res = await handleSiteAccess(
    post({ password: "Falcons-preview-2026", next: "/ar/programmes" }),
    ENV,
    fetchImpl,
  );
  assert.equal(res.status, 303);
  assert.equal(res.headers.get("location"), "/ar/programmes");
  assert.match(res.headers.get("set-cookie") ?? "", new RegExp(`^${SITE_ACCESS_COOKIE}=`));
  assert.equal(res.headers.get("cache-control"), "private, no-store");
  // The API got the host and the password in the body, the visitor's address with our proof, and
  // never the visitor's cookies.
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, "https://api.example.test/sites/access");
  assert.deepEqual(JSON.parse(calls[0].init.body), {
    host: "falcons.academorix.site",
    password: "Falcons-preview-2026",
  });
  assert.equal(calls[0].init.headers["X-Forwarded-For"], "203.0.113.7");
  assert.equal(calls[0].init.headers["X-Academorix-Edge-Proof"], ENV.EDGE_WORKER_SHARED_SECRET);
  assert.equal(JSON.stringify(calls[0].init.headers).includes("session_token"), false);
  assert.equal(calls[0].init.redirect, "manual");
  // The password is never in an address.
  assert.equal(res.headers.get("location").includes("Falcons"), false);
});

test("a wrong password, too many tries or an API it can't reach: back with a notice, no cookie", async () => {
  for (const [answer, status, notice] of [
    [{ outcome: "wrong", token: null, maxAgeSeconds: null }, 200, "wrong"],
    [{ outcome: "rate_limited", token: null, maxAgeSeconds: null }, 200, "wait"],
    [{}, 500, "off"],
    // A malformed value is never put in the cookie.
    [{ outcome: "ok", token: "forged", maxAgeSeconds: 600 }, 200, "off"],
  ]) {
    const { fetchImpl } = api(answer, status);
    const res = await handleSiteAccess(post({ password: "guess", next: "/" }), ENV, fetchImpl);
    assert.equal(res.status, 303);
    assert.equal(res.headers.get("location"), `/?access=${notice}`);
    assert.equal(res.headers.has("set-cookie"), false);
  }
  // A site that is not protected (any more): back to the page, plainly.
  const { fetchImpl } = api({ outcome: "not_protected", token: null, maxAgeSeconds: null });
  const res = await handleSiteAccess(post({ password: "x", next: "/ru" }), ENV, fetchImpl);
  assert.equal(res.headers.get("location"), "/ru");
});

test("only a same-origin POST is read; without the proof no visitor address is forwarded", async () => {
  const { calls, fetchImpl } = api({ outcome: "wrong", token: null, maxAgeSeconds: null });
  assert.equal(
    (await handleSiteAccess(new Request(`${HOST}${SITE_ACCESS_PATH}`), ENV, fetchImpl)).status,
    405,
  );
  const cross = await handleSiteAccess(
    post({ password: "x" }, { origin: "https://evil.example" }),
    ENV,
    fetchImpl,
  );
  assert.equal(cross.status, 403);
  assert.equal(calls.length, 0);
  await handleSiteAccess(
    post({ password: "x" }),
    { ACADEMORIX_API_URL: ENV.ACADEMORIX_API_URL },
    fetchImpl,
  );
  assert.equal(calls[0].init.headers["X-Forwarded-For"], undefined);
  const empty = await handleSiteAccess(post({ password: "", next: "/" }), ENV, fetchImpl);
  assert.equal(empty.headers.get("location"), "/?access=wrong");
  assert.equal(calls.length, 1);
});

test("the Worker answers the form itself, before the app, and still drops every credential", () => {
  const entry = read("custom-worker.mjs");
  assert.match(entry, /from "\.\/lib\/site-access\.ts"/);
  const access = entry.indexOf("isSiteAccessPath(path)");
  const app = entry.indexOf("openNext.fetch(withoutCredentials(request)");
  assert.ok(access > 0 && app > access, "the form is answered before the app runs");
  assert.match(entry, /const request = withSiteAccess\(arrived\)/);
  assert.match(entry, /handleSiteAccess\(arrived, env\)/);
});

test("a holding mode is never listed: robots.txt closed, the sitemap empty, llms.txt closed", () => {
  // The lookup answers no site for a holding mode (the API's resolve is a miss), so the three
  // files see what they see for an unknown host.
  assert.deepEqual(
    robotsFile({ primaryHost: null, noIndex: false, indexable: true }).rules.map((r) => r.disallow),
    ["/", "/"],
  );
  assert.equal(siteOpen({ primaryHost: null, noIndex: false, indexable: true }), false);
  assert.match(read("app/sitemap.ts"), /if \(!found\) return \[\];/);
  // An unlocked password-mode site is "don't index": closed the same way (its noIndex).
  assert.deepEqual(
    robotsFile({
      primaryHost: "falcons.academorix.site",
      noIndex: true,
      indexable: true,
    }).rules.map((r) => r.disallow),
    ["/", "/"],
  );
  assert.equal(
    siteOpen({ primaryHost: "falcons.academorix.site", noIndex: true, indexable: true }),
    false,
  );
});

test("an unlocked password-mode site is drawn as don't index, and never kept for anyone else", () => {
  const src = read("lib/site.ts");
  assert.match(src, /noIndex: true/);
  assert.match(src, /raw = unlisted\(unlocked\)/);
  // The unlocked answer is fetched outside the per-host cache and never stored as the host's
  // last good copy for an outage.
  assert.equal((src.match(/lastGood\.set\(/g) ?? []).length, 1);
  const unlocked = src.slice(src.indexOf("async function unlockedSite("));
  assert.match(unlocked, /cache: "no-store"/);
  assert.match(unlocked, /"X-Site-Access": access/);
  assert.match(unlocked, /redirect: "manual"/);
});

test("the holding page says noindex and is drawn on every path", () => {
  const page = read("app/[locale]/[[...path]]/page.tsx");
  assert.match(
    page,
    /robots: \{ index: false, follow: false, googleBot: \{ index: false, follow: false \} \}/,
  );
  // Before anything else of the site: no page of a site that is not live is ever drawn.
  const held = page.indexOf("const held = await holding(params, searchParams);");
  assert.ok(
    held > 0 && held < page.lastIndexOf("const view = await notFoundView(params, searchParams);"),
  );
  const holding = read("components/site/holding.tsx");
  assert.match(holding, /seo: \{ noIndex: true \}/);
  // The password goes only to the Worker's route, by POST; the notify form is the site's own form.
  assert.match(holding, /<form action=\{SITE_ACCESS_PATH\} className="st-form" method="post">/);
  assert.match(holding, /<EnquiryWidgetBody/);
});
