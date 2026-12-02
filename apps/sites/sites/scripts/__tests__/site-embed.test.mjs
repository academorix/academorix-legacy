/**
 * The embeddable widgets on the sites Worker (study 03-embed-widgets, canvas EmbedMap): the path
 * rule, the off switch, the framing rule (unframable unless the publishable key's allowed sites,
 * the console origin or SITES_EMBED_FRAMING open it to the embedding page's one origin), the
 * header exception, the key's API read and its short memory, the rewrites, the Worker wiring, the
 * frame route, the loader's and the frame script's message rules, the strings and the local host
 * test page.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { Script, createContext } from "node:vm";
import { gzipSync } from "node:zlib";

import nextConfig from "../../next.config.mjs";
import {
  EMBED_FRAME_SCRIPT,
  EMBED_KEY,
  EMBED_LOADER,
  EMBED_WIDGETS,
  accessAllows,
  accessCache,
  edgeOf,
  accessFrom,
  apiAccess,
  embedEventOf,
  embedFramedPolicy,
  embedGoHref,
  embedGoOf,
  embedKeyOf,
  embedOptions,
  embedWidgetOf,
  framingMode,
  isAllowedParent,
  isEmbedPath,
  isEmbedWidget,
  mayFrame,
  parentOriginFrom,
  refererOrigin,
  renderedParentOrigin,
  reportEmbedView,
  siteMatches,
  widgetsOn,
  withEmbedHeaders,
} from "../../src/functions/embed.function.ts";
import { isConsoleOrigin } from "../../src/functions/preview.function.ts";
import { W } from "../fixtures/words.mjs";
import {
  CONTENT_SECURITY_POLICY,
  withResponseHeaders,
} from "../../src/functions/security-headers.function.mjs";
import { integrity, outputs, serve, versionOf } from "../build-embed.mjs";
import { hostPage, hostServer } from "../embed-host.mjs";

const SITES = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const read = (...p) => readFileSync(join(SITES, ...p), "utf8");
const require = createRequire(import.meta.url);
const code = (src) => src.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "");

const WIDGETS = { en: W.en.widgets, ar: W.ar.widgets, ru: W.ru.widgets };
const LOCAL = "http://localhost:3175";

/** A frame as the app renders it: the layout writes the parent origin on <html>. */
const frameHtml = (origin, body = "<main>widget</main>") =>
  `<!DOCTYPE html><html data-embed=""${origin ? ` data-parent-origin="${origin}"` : ""} lang="en"><head></head><body>${body}</body></html>`;

/** An answer as the Worker has it before the exception: the site's own headers already set. */
const answer = (html, status = 200) =>
  withResponseHeaders(
    new Response(html, { status, headers: { "content-type": "text/html; charset=utf-8" } }),
    "staging",
  );

test("only /~embed/ right after the host or a language prefix is an embed path", () => {
  for (const p of [
    "/~embed/timetable",
    "/ar/~embed/trial",
    "/en/~embed/x",
    "/ru/~embed/open-day",
    "/fr/~embed/x",
    "/zh-Hans/~embed/trial",
    "/pt-BR/~embed/open-day",
  ])
    assert.equal(isEmbedPath(p), true, p);
  for (const p of [
    "/",
    "/~embed",
    "/embed/timetable",
    "/about/~embed/x",
    "/xx/~embed/x",
    "/zh-hans/~embed/x",
    "/%7Eembed/x",
    "/~preview/abc",
    "/_/~embed/x",
  ])
    assert.equal(isEmbedPath(p), false, p);
});

test("the widgets of version 1, and options that fall back instead of failing", () => {
  // The display widgets, fixtures and results (06-E) and the two form widgets (EmbedForms).
  assert.deepEqual(
    [...EMBED_WIDGETS],
    ["timetable", "programmes", "open-day", "trial", "branches", "results", "register", "enquiry"],
  );
  for (const w of EMBED_WIDGETS) assert.equal(isEmbedWidget(w), true, w);
  for (const w of ["go", "news", "", "TRIAL", "trial/"]) assert.equal(isEmbedWidget(w), false, w);
  const none = { only: null, key: null, test: false };
  assert.deepEqual(embedOptions({}), {
    look: "card",
    theme: "auto",
    id: null,
    inDialog: false,
    ...none,
  });
  assert.deepEqual(embedOptions({ look: "Plain", theme: "dark", id: "w12", in: "dialog" }), {
    look: "plain",
    theme: "dark",
    id: "w12",
    inDialog: true,
    ...none,
  });
  // The host page's one branch (`only=`), the key and a test key's tag.
  const testKey = `pk_test_ae1_${"T".repeat(32)}`;
  const live = `pk_live_ae1_${"L".repeat(32)}`;
  assert.equal(embedOptions({ only: "downtown" }).only, "downtown");
  for (const bad of ["", "a b", "<x>", "x".repeat(41)])
    assert.equal(embedOptions({ only: bad }).only, null);
  assert.deepEqual(
    [embedOptions({ key: testKey }).key, embedOptions({ key: testKey }).test],
    [testKey, true],
  );
  assert.deepEqual(
    [embedOptions({ key: live }).key, embedOptions({ key: live }).test],
    [live, false],
  );
  assert.deepEqual(
    [embedOptions({ key: "pk_test_x" }).key, embedOptions({ key: "pk_test_x" }).test],
    [null, false],
  );
  assert.deepEqual(embedOptions({ look: ["compact", "card"], theme: "night" }).look, "compact");
  assert.equal(embedOptions({ theme: "night" }).theme, "auto");
  // An id is a short word: anything else means the frame posts nothing.
  for (const id of ["", "w1;", "<x>", "a".repeat(17), "w 1"])
    assert.equal(embedOptions({ id }).id, null, id);
});

test("the widgets are off unless SITES_WIDGETS is exactly on", () => {
  assert.equal(widgetsOn("on"), true);
  assert.equal(widgetsOn(" ON "), true);
  for (const v of [undefined, null, "", "1", "true", "yes", "off"])
    assert.equal(widgetsOn(v), false);
  // The route checks it in the layout and the page, before any fetch.
  const layout = read("src", "app", "embed", "[locale]", "[widget]", "layout.tsx");
  const page = read("src", "app", "embed", "[locale]", "[widget]", "page.tsx");
  assert.match(layout, /if \(!widgetsOn\(process\.env\.SITES_WIDGETS\)\) notFound\(\);/);
  assert.match(page, /if \(!widgetsOn\(process\.env\.SITES_WIDGETS\)\) return null;/);
  assert.ok(
    layout.indexOf("widgetsOn(") < layout.indexOf("currentSite()"),
    "the switch is read before the site is looked up",
  );
});

test("framing: none by default; dev opens exactly one local parent origin", () => {
  assert.equal(framingMode(undefined), "none");
  assert.equal(framingMode("Dev"), "dev");
  for (const v of ["", "on", "all", "*", "https://example.com"])
    assert.equal(framingMode(v), "none");
  for (const o of ["http://localhost:3175", "http://127.0.0.1:8080"])
    assert.equal(isAllowedParent(o, "dev"), true, o);
  for (const o of [
    "http://localhost",
    "https://localhost:3175",
    "http://localhost:3175/",
    "http://LOCALHOST:3175",
    "http://localhost.example:3175",
    "http://[::1]:3175",
    "http://elite.localhost:3160",
    "https://www.elitesports.example",
    "*",
    "null",
    "",
    null,
  ])
    assert.equal(isAllowedParent(o, "dev"), false, String(o));
  assert.equal(isAllowedParent(LOCAL, "none"), false);
  assert.equal(parentOriginFrom(`${LOCAL}/for-families?x=1`, "dev"), LOCAL);
  assert.equal(parentOriginFrom(`${LOCAL}/`, "none"), null);
  assert.equal(parentOriginFrom("https://blog.elitesports.example/", "dev"), null);
  assert.equal(parentOriginFrom("not a url", "dev"), null);
  assert.equal(parentOriginFrom(null, "dev"), null);
});

test("the exception: a 200 is framable by the rendered parent only when allowed; else as today", async () => {
  // Allowed: that origin alone, no X-Frame-Options, never cached or indexed.
  const ok = await withEmbedHeaders(answer(frameHtml(LOCAL)), "dev");
  assert.equal(ok.status, 200);
  assert.equal(
    ok.headers.get("Content-Security-Policy"),
    CONTENT_SECURITY_POLICY.replace("frame-ancestors 'none'", `frame-ancestors ${LOCAL}`),
  );
  assert.equal(ok.headers.has("X-Frame-Options"), false);
  assert.equal(ok.headers.get("Cache-Control"), "no-store");
  assert.equal(ok.headers.get("X-Robots-Tag"), "noindex, nofollow");
  assert.equal(await ok.text(), frameHtml(LOCAL));
  // Framing off, an outside origin, no origin, or an attribute outside <html>: unframable.
  for (const [html, mode] of [
    [frameHtml(LOCAL), undefined],
    [frameHtml(LOCAL), "on"],
    [frameHtml("https://blog.elitesports.example"), "dev"],
    [frameHtml(null), "dev"],
    [frameHtml(null, `<p data-parent-origin="${LOCAL}">x</p>`), "dev"],
  ]) {
    const res = await withEmbedHeaders(answer(html), mode);
    assert.match(res.headers.get("Content-Security-Policy"), /frame-ancestors 'none'/);
    assert.equal(res.headers.get("X-Frame-Options"), "DENY");
    assert.equal(res.headers.get("Cache-Control"), "no-store");
  }
  // Anything but a 200 is returned untouched (the site's own headers).
  for (const status of [404, 500, 302]) {
    const res = await withEmbedHeaders(answer(frameHtml(LOCAL), status), "dev");
    assert.equal(res.status, status);
    assert.match(res.headers.get("Content-Security-Policy"), /frame-ancestors 'none'/);
    assert.equal(res.headers.get("X-Frame-Options"), "DENY");
  }
  // Only the frame-ancestors part ever changes, and only when the policy has it.
  assert.equal(embedFramedPolicy("default-src 'self'", LOCAL), null);
  assert.equal(renderedParentOrigin(frameHtml(LOCAL)), LOCAL);
  assert.equal(renderedParentOrigin("<html lang=en>"), null);
});

const KEY = "pk_live_ae1_7Gq2Hc9LmR4tVx8Nd3Wp6Kb1Ys5Fj0Ta";
const SITE = "https://www.elitesports.example";
const ACCESS = { sites: [SITE, "https://*.elitesports.example"], test: false };

test("the publishable key: read from the frame's address only when well-formed", () => {
  assert.equal(embedKeyOf(`v=1&key=${KEY}`), KEY);
  assert.equal(
    embedKeyOf(new URLSearchParams({ key: KEY.replace("live", "test") })),
    KEY.replace("live", "test"),
  );
  for (const q of [
    "",
    "key=",
    "key=pk_live_short",
    `key=${KEY}x`,
    `key=sk_live_ae1_${"a".repeat(32)}`,
    null,
  ])
    assert.equal(embedKeyOf(q), null, String(q));
  assert.equal(EMBED_KEY.test(KEY), true);
  assert.equal(embedWidgetOf("/~embed/trial"), "trial");
  assert.equal(embedWidgetOf("/ar/~embed/open-day"), "open-day");
  assert.equal(embedWidgetOf("/~embed/trial/x"), null);
  assert.equal(refererOrigin("https://www.elitesports.example/free-trial?x=1"), SITE);
  assert.equal(refererOrigin("http://localhost:3000/"), "http://localhost:3000");
  for (const r of ["", null, "not a url", "file:///etc/passwd", "javascript:alert(1)"])
    assert.equal(refererOrigin(r), null, String(r));
});

test("allowed sites: the same origin, or one label under a wildcard; never a bare wildcard", () => {
  assert.equal(siteMatches(SITE, SITE), true);
  assert.equal(
    siteMatches("https://*.elitesports.example", "https://blog.elitesports.example"),
    true,
  );
  for (const o of [
    "https://elitesports.example",
    "https://a.b.elitesports.example",
    "http://blog.elitesports.example",
    "https://blog.elitesports.example:8443",
    "https://blog.elitesports.example.evil",
  ])
    assert.equal(siteMatches("https://*.elitesports.example", o), false, o);
  assert.equal(accessAllows(ACCESS, "https://shop.elitesports.example"), true);
  assert.equal(accessAllows(ACCESS, "https://stranger.example"), false);
  assert.equal(accessAllows(null, SITE), false);
  // The API's answer, checked: a bare wildcard, a path or a wrong shape is a miss.
  assert.deepEqual(accessFrom({ sites: [SITE, "http://localhost:3000"], test: true }), {
    sites: [SITE, "http://localhost:3000"],
    test: true,
  });
  for (const body of [
    null,
    "x",
    { sites: ["*"], test: false },
    { sites: ["https://*"], test: false },
    { sites: [`${SITE}/path`], test: false },
    { sites: [SITE] },
    { sites: Array(11).fill(SITE), test: false },
  ])
    assert.equal(accessFrom(body), null, JSON.stringify(body));
});

test("framing by key: the embedding page's one origin when listed, 'none' on every miss", async () => {
  const frame = (origin) => answer(frameHtml(origin));
  const fa = async (res) =>
    /frame-ancestors ([^;]*)/.exec((await res).headers.get("Content-Security-Policy"))[1];
  assert.equal(await fa(withEmbedHeaders(frame(SITE), undefined, { access: ACCESS })), SITE);
  // A wildcard site opens to the page's exact origin, never to the wildcard.
  assert.equal(
    await fa(
      withEmbedHeaders(frame("https://blog.elitesports.example"), undefined, { access: ACCESS }),
    ),
    "https://blog.elitesports.example",
  );
  const ok = await withEmbedHeaders(frame(SITE), undefined, { access: ACCESS });
  assert.equal(ok.headers.has("X-Frame-Options"), false);
  assert.equal(ok.headers.get("Cache-Control"), "no-store");
  for (const [origin, rules] of [
    ["https://stranger.example", { access: ACCESS }],
    [SITE, { access: null }],
    [SITE, {}],
    [null, { access: ACCESS }],
    ["https://elitesports.example", { access: ACCESS }],
  ]) {
    const res = await withEmbedHeaders(frame(origin), "on", rules);
    assert.match(
      res.headers.get("Content-Security-Policy"),
      /frame-ancestors 'none'/,
      String(origin),
    );
    assert.equal(res.headers.get("X-Frame-Options"), "DENY");
  }
  // The console of this environment (the set-up preview) frames without a key.
  const consoleOk = (o) => isConsoleOrigin(o, "production");
  assert.equal(mayFrame("https://console.academorix.com", undefined, { console: consoleOk }), true);
  // The retired `app.` only redirects to `console.` (25 Nov), so it frames nothing.
  assert.equal(mayFrame("https://app.academorix.com", undefined, { console: consoleOk }), false);
  assert.equal(
    mayFrame("https://elite.sites.academorix.com", undefined, { console: consoleOk }),
    false,
  );
  assert.equal(mayFrame(LOCAL, "dev"), true);
  assert.equal(mayFrame(LOCAL, undefined), false);
});

test("the key's API read: one GET, a checked answer, a miss on anything else", async () => {
  const calls = [];
  const fake = (status, body) => async (url, init) => {
    calls.push({ url, init });
    if (status === "throw") throw new Error("down");
    return new Response(JSON.stringify(body), { status });
  };
  const fetchAccess = apiAccess("https://api.example/", fake(200, ACCESS));
  assert.deepEqual(await fetchAccess("elite.sites.academorix.com", KEY), ACCESS);
  assert.equal(
    calls[0].url,
    `https://api.example/sites/widget-access?host=elite.sites.academorix.com&key=${KEY}`,
  );
  assert.equal(calls[0].init.headers.cookie, undefined);
  assert.equal(await apiAccess("https://api.example", fake(404, {}))("h.example", KEY), null);
  assert.equal(
    await apiAccess("https://api.example", fake(200, { sites: ["*"], test: false }))("h", KEY),
    null,
  );
  assert.equal(await apiAccess("https://api.example", fake("throw"))("h", KEY), null);
  assert.equal(await apiAccess("", fake(200, ACCESS))("h", KEY), null);
  assert.equal(await apiAccess("https://api.example", fake(200, ACCESS))("h", "pk_bad"), null);
  // Counting: a POST with the host, key, widget and parent origin only.
  const posts = [];
  await reportEmbedView(
    "https://api.example",
    { host: "elite.sites.academorix.com", key: KEY, widget: "trial", parent: SITE },
    async (url, init) => {
      posts.push({ url, body: JSON.parse(init.body), method: init.method });
      return new Response("{}");
    },
  );
  assert.deepEqual(posts, [
    {
      url: "https://api.example/sites/widget-seen",
      method: "POST",
      body: {
        host: "elite.sites.academorix.com",
        key: KEY,
        widget: "trial",
        parent: SITE,
        event: "view",
      },
    },
  ]);
  await reportEmbedView("https://api.example", posts[0].body, async () => {
    throw new Error("down");
  });
});

test("the API calls of the Worker carry the visitor's address and the Worker's proof, never a cookie", async () => {
  const seen = [];
  const spy = async (url, init) => {
    seen.push({ url, headers: init.headers });
    return new Response(JSON.stringify(ACCESS), { status: 200 });
  };
  const edge = { ip: " 203.0.113.9 ", proof: "proof-value" };
  await apiAccess("https://api.example", spy)("elite.sites.academorix.com", KEY, edge);
  await reportEmbedView(
    "https://api.example",
    { host: "elite.sites.academorix.com", key: KEY, widget: "trial", parent: SITE },
    spy,
    edge,
  );
  for (const call of seen) {
    assert.equal(call.headers["X-Forwarded-For"], "203.0.113.9");
    assert.equal(call.headers["X-Academorix-Edge-Proof"], "proof-value");
    assert.equal(call.headers.cookie, undefined);
    assert.equal(call.headers.authorization, undefined);
  }
  // The counter carries the Worker's bearer (ACA-2451); the access read never does.
  seen.length = 0;
  const withToken = { ...edge, formsToken: " forms-token " };
  await apiAccess("https://api.example", spy)("elite.sites.academorix.com", KEY, withToken);
  await reportEmbedView(
    "https://api.example",
    { host: "elite.sites.academorix.com", key: KEY, widget: "trial", parent: SITE },
    spy,
    withToken,
  );
  assert.equal(seen[0].headers["X-Sites-Forms-Token"], undefined);
  assert.equal(seen[1].headers["X-Sites-Forms-Token"], "forms-token");
  assert.deepEqual(
    edgeOf(
      { headers: { get: (n) => (n === "cf-connecting-ip" ? "203.0.113.9" : null) } },
      { EDGE_WORKER_SHARED_SECRET: "p", SITES_FORMS_TOKEN: "t" },
    ),
    { ip: "203.0.113.9", proof: "p", formsToken: "t" },
  );
  // no proof (local development), no address: nothing is forwarded (the API would ignore it anyway)
  seen.length = 0;
  await apiAccess("https://api.example", spy)("h", KEY, { ip: "203.0.113.9", proof: undefined });
  await apiAccess("https://api.example", spy)("h", KEY);
  assert.deepEqual(Object.keys(seen[0].headers), ["accept"]);
  assert.deepEqual(Object.keys(seen[1].headers), ["accept"]);
  // the identity comes from cf-connecting-ip and the env's secret only
  const req = new Request("https://elite.sites.academorix.com/~embed/trial", {
    headers: { "cf-connecting-ip": "198.51.100.4", "x-forwarded-for": "10.0.0.1", cookie: "a=b" },
  });
  assert.deepEqual(edgeOf(req, { EDGE_WORKER_SHARED_SECRET: "s" }), {
    ip: "198.51.100.4",
    proof: "s",
  });
  // the memory passes the identity to the read on a miss
  let got;
  await accessCache(async (_h, _k, e) => {
    got = e;
    return ACCESS;
  })("a", KEY, edge);
  assert.equal(got, edge);
});

test("the key's short memory: a minute per host and key, a miss for 15 s, bounded", async () => {
  let t = 0;
  let asked = 0;
  let answer_ = ACCESS;
  const cached = accessCache(
    async () => {
      asked++;
      return answer_;
    },
    { now: () => t, max: 2 },
  );
  assert.deepEqual(await cached("a", KEY), ACCESS);
  t = 59_000;
  await cached("a", KEY);
  assert.equal(asked, 1);
  t = 60_000;
  answer_ = null;
  assert.equal(await cached("a", KEY), null);
  assert.equal(asked, 2);
  t = 74_000;
  await cached("a", KEY);
  assert.equal(asked, 2);
  t = 75_000;
  await cached("a", KEY);
  assert.equal(asked, 3);
  // Another host is its own entry; the oldest goes when full.
  await cached("b", KEY);
  await cached("c", KEY);
  await cached("a", KEY);
  assert.equal(asked, 6);
});

/** = rewritten() in site-preview.test.mjs: every matching beforeFiles rule in turn. */
async function rewritten(path) {
  const { pathToRegexp, match, compile } = require("next/dist/compiled/path-to-regexp");
  const { beforeFiles } = await nextConfig.rewrites();
  const opts = { strict: true, sensitive: false, delimiter: "/" };
  for (const rule of beforeFiles) {
    if (!pathToRegexp(rule.source, [], opts).test(path)) continue;
    const { params } = match(rule.source, { ...opts, decode: (x) => x })(path);
    path = compile(rule.destination, { validate: false })(params);
  }
  return path;
}

test("the rewrites send a widget address to the embed route and every other one as before", async () => {
  for (const [from, to] of [
    ["/~embed/timetable", "/embed/_/timetable"],
    ["/~embed/open-day", "/embed/_/open-day"],
    ["/ar/~embed/trial", "/embed/ar/trial"],
    ["/ru/~embed/branches", "/embed/ru/branches"],
    // The site and the preview, as before.
    ["/", "/_"],
    ["/about", "/_/about"],
    ["/ar/about", "/ar/about"],
    [
      "/~preview/abcdefghijklmnopqrstuvwxyzABCDEF",
      "/site-preview/_/abcdefghijklmnopqrstuvwxyzABCDEF",
    ],
    // The route's own folder is an ordinary (missing) site page; deeper paths are not widgets.
    ["/embed/_/timetable", "/_/embed/_/timetable"],
    ["/about/~embed/x", "/_/about/~embed/x"],
    ["/~embed/timetable/extra", "/_/~embed/timetable/extra"],
  ])
    assert.equal(await rewritten(from), to, from);
});

test("the Worker sends embed paths to their own branch, before any not-found view", () => {
  const entry = code(read("src", "worker", "custom-worker.mjs"));
  assert.match(
    entry,
    /import \{[^}]*\bisEmbedPath\b[^}]*\bwithEmbedHeaders\b[^}]*\} from "\.\.\/functions\/embed\.function\.ts"/,
  );
  const main = entry.slice(entry.indexOf("export default"));
  const first = main.indexOf("openNext.fetch(withoutCredentials(request)");
  const branchAt = main.indexOf("if (isEmbedPath(path))");
  const notFoundAt = main.indexOf("notFoundViewRequest");
  assert.ok(
    first > 0 && branchAt > first && notFoundAt > branchAt,
    "order: fetch, embed, not-found",
  );
  const branch = main.slice(branchAt, notFoundAt);
  assert.match(
    branch,
    /withEmbedHeaders\(\s*withResponseHeaders\(withoutSetCookie\(res\), env\.ACADEMORIX_APP_ENV, path\),\s*env\.SITES_EMBED_FRAMING,\s*\{/,
  );
  // The key from the address, its allowed sites (only for a 200), the console origin; counted after.
  assert.match(branch, /const key = embedKeyOf\(url\.searchParams\);/);
  assert.match(
    branch,
    /access:\s*key && res\.status === 200\s*\? await accessFor\(env, url\.hostname, key, edgeOf\(request, env\)\)\s*: null/,
  );
  assert.match(branch, /console: \(origin\) => isConsoleOrigin\(origin, env\.ACADEMORIX_APP_ENV\)/);
  assert.match(branch, /ctx\.waitUntil\(\s*reportEmbedView\(/);
  // Both calls to the API carry the visitor's address and the Worker's proof (audit w12, r-security).
  assert.match(branch, /undefined,\s*edgeOf\(request, env\),\s*\),\s*\);/);
  assert.match(branch, /return out;/);
  // Every other path keeps its headers: the exception is applied nowhere else.
  assert.equal(entry.match(/withEmbedHeaders\(/g)?.length, 1);
  // The shared headers still refuse framing for every path (next dev and static assets too).
  assert.match(CONTENT_SECURITY_POLICY, /frame-ancestors 'none'/);
});

test("the frame route: its own root layout, the published stylesheet, the frame script, noindex", () => {
  const layout = read("src", "app", "embed", "[locale]", "[widget]", "layout.tsx");
  const page = read("src", "app", "embed", "[locale]", "[widget]", "page.tsx");
  const published = read("src", "app", "[locale]", "layout.tsx");
  const sheet = (src) => /const V2_STYLESHEET = "([^"]+)"/.exec(src)?.[1];
  assert.equal(sheet(layout), sheet(published));
  // Not the classic stylesheet: it paints the page and declares a colour scheme.
  assert.equal(/styles\/site\.css|styles\/fonts\.css/.test(layout), false);
  assert.match(layout, /data-parent-origin=\{parent \?\? undefined\}/);
  // The parent named on <html> is the Referer's origin; the Worker decides whether it may frame.
  assert.match(layout, /const parent = refererOrigin\(\(await headers\(\)\)\.get\("referer"\)\);/);
  assert.match(layout, /<script defer src=\{EMBED_FRAME_SCRIPT\} \/>/);
  assert.match(layout, /robots: \{ index: false, follow: false \}/);
  assert.equal(EMBED_FRAME_SCRIPT, "/embed/v1/frame.js");
  assert.equal(EMBED_LOADER, "/embed/v1/loader.js");
  // A browser request for anything but a frame is a 404.
  assert.match(page, /if \(dest && dest !== "iframe"\) return null;/);
  // Display only: no widget renders a form or posts anything.
  for (const f of ["bodies.tsx", "common.tsx", "frame.tsx"]) {
    const src = read("src", "components", "site", "widgets", f);
    assert.equal(/<form|method=|action=/i.test(src), false, f);
  }
});

const loader = read("public", "embed", "v1", "loader.js");
const frame = read("public", "embed", "v1", "frame.js");

test("the loader: plain script, small, no cookies or storage, one request of its own (its words)", () => {
  assert.doesNotThrow(() => new Script(loader), "parses as a classic script");
  assert.ok(gzipSync(loader).length <= 6_000, `${gzipSync(loader).length} bytes gzipped`);
  const c = code(loader);
  for (const word of [
    "document.cookie",
    "localStorage",
    "sessionStorage",
    "indexedDB",
    "XMLHttpRequest",
    "sendBeacon",
    "import(",
    "eval(",
    "new Function",
  ])
    assert.equal(c.includes(word), false, word);
  // Its one request is the words of its buttons and panel: the site's own, no credentials.
  assert.equal(c.match(/fetch\(/g)?.length, 1);
  assert.match(c, /fetch\(ORIGIN \+ "\/embed\/v1\/words"/);
  assert.match(c, /credentials: "omit"/);
  assert.match(c, /referrerPolicy: "no-referrer"/);
  // No word of the loader is written in it: no catalogue of phrases, no language table.
  assert.equal(/const WORDS\b/.test(c), false);
  // Posts only to the sites origin, never "*".
  assert.equal(/postMessage\([^)]*["']\*["']/.test(c), false);
  assert.match(c, /postMessage\([\s\S]*?ORIGIN,?\s*\)/);
  // Accepts only that origin, that frame's window, the known words and a bounded number.
  assert.match(c, /if \(e\.origin !== ORIGIN\) return;/);
  assert.match(c, /e\.source !== state\.iframe\.contentWindow/);
  assert.match(c, /d\.source !== SOURCE \|\| d\.v !== 1/);
  assert.match(c, /typeof h !== "number" \|\| !isFinite\(h\) \|\| h < 0 \|\| h > 20000/);
  // The frame: titled, sandboxed, strict referrer, no powerful features, in a closed shadow root.
  assert.match(c, /title: title/);
  assert.match(
    c,
    /sandbox:\s*"allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox"/,
  );
  assert.match(c, /referrerpolicy: "strict-origin"/);
  assert.match(c, /allow: "camera 'none'; microphone 'none'; geolocation 'none'; payment 'none'"/);
  assert.match(c, /attachShadow\(\{ mode: "closed" \}\)/);
  // The fallback: the child link (a slot) until ready; a panel after 4 s without an answer.
  assert.match(c, /createElement\("slot"\)/);
  assert.match(c, /const WAIT = 4000;/);
  // The publishable key: read from its own script tag, checked, and sent in the frame's address.
  assert.match(c, /me\.getAttribute\("data-key"\)/);
  assert.match(c, /\(KEY \? "&key=" \+ KEY : ""\)/);
  // Without a key the fallback says the widget isn't set up for this site (canvas EmbedFallback,
  // EmbedForms for the two forms).
  assert.match(c, /!KEY\s*\?\s*trial\s*\?\s*f\.wrongTrial\s*:\s*form\s*\?\s*f\["wrong" \+ form\]/);
  // Every element of version 1, with its reserved height; `branch` narrows the frame (`only=`).
  const list = new Script(`(${/const WIDGETS = (\[[^\]]*\])/.exec(c)[1]})`).runInContext(
    createContext({}),
  );
  assert.deepEqual(Array.from(list), [...EMBED_WIDGETS]);
  for (const w of EMBED_WIDGETS) assert.match(c, new RegExp(`(^|[\\s{])"?${w}"?: \\d+,`, "m"), w);
  assert.match(c, /"&only=" \+ el\.getAttribute\("branch"\)/);
  // Button mode: a native modal dialog, a 44 px close, focus back to the button on close.
  assert.match(c, /dialog\.showModal\(\)/);
  assert.match(c, /width:44px;height:44px/);
  assert.match(c, /addEventListener\("close", function \(\) \{[\s\S]*?open\.focus\(\);/);
  assert.match(c, /if \(e\.target === dialog\) shut\(\);/);
});

test("the loader's words are the site's catalogue: en, ar and ru, the same keys, every widget", () => {
  const keys = (o, p = "") =>
    Object.entries(o).flatMap(([k, v]) => (typeof v === "string" ? [p + k] : keys(v, `${p}${k}.`)));
  const loaderWords = (l) => W[l].widgets.loader;
  for (const l of ["ar", "ru"])
    assert.deepEqual(keys(loaderWords(l)).sort(), keys(loaderWords("en")).sort(), l);
  for (const w of EMBED_WIDGETS)
    for (const l of ["en", "ar", "ru"])
      assert.ok(loaderWords(l).open[w] && loaderWords(l).title[w], `${l} ${w}`);
  for (const v of Object.values(loaderWords("ar").fail)) assert.match(v, /[؀-ۿ]/, v);
  for (const v of Object.values(loaderWords("ru").fail)) assert.match(v, /[Ѐ-ӿ]/, v);
  // The words the loader reads are the ones the panel names.
  for (const k of ["wrong", "wrongTrial", "downTrial", "stillTrial", "wrongReg", "downReg"])
    assert.ok(loaderWords("en").fail[k], k);
  // The route that serves them: this site's own, any page may read them, nothing is stored.
  const route = code(read("src", "app", "embed", "v1", "words", "route.ts"));
  assert.match(route, /if \(!widgetsOn\(process\.env\.SITES_WIDGETS\)\) return miss\(\);/);
  assert.match(route, /"Access-Control-Allow-Origin": "\*"/);
  assert.match(route, /wordsFor\(found\.words, locale\)\.widgets\.loader/);
  assert.equal(/Set-Cookie|cookies\(|headers\(\)/.test(route), false);
  // The catch-all rewrite leaves the route alone.
  assert.match(read("next.config.mjs"), /api\/revalidate\$\|embed\/v1\/words\$/);
});

test("the frame script talks to the rendered parent only, and only words and numbers", () => {
  assert.doesNotThrow(() => new Script(frame));
  const c = code(frame);
  assert.match(c, /getAttribute\("data-parent-origin"\)/);
  assert.match(c, /window\.parent\.postMessage\(msg, parentOrigin\)/);
  assert.equal(/postMessage\([^)]*["']\*["']/.test(c), false);
  assert.match(c, /if \(e\.source !== window\.parent \|\| e\.origin !== parentOrigin\) return;/);
  assert.match(c, /d\.type !== "theme"/);
  for (const word of ["document.cookie", "localStorage", "sessionStorage", "fetch(", "innerHTML"])
    assert.equal(c.includes(word), false, word);
  // Its messages carry a type and a height, nothing read from the page's text.
  for (const m of c.matchAll(/post\(\{([^}]*)\}\)/g))
    assert.match(m[1], /^\s*type: "(ready|resize)"(, height: h)?\s*$/, m[1]);
});

test("widget strings: en, ar and ru with the same keys, real words, the copy rules", () => {
  const flat = (o, p = "") =>
    Object.entries(o).flatMap(([k, v]) =>
      typeof v === "string" ? [[p + k, v]] : flat(v, `${p}${k}.`),
    );
  const keys = (l) => flat(WIDGETS[l]).map(([k]) => k);
  assert.deepEqual(keys("ar"), keys("en"));
  assert.deepEqual(keys("ru"), keys("en"));
  for (const w of EMBED_WIDGETS) assert.ok(WIDGETS.en.title[w], w);
  for (const [k, v] of flat(WIDGETS.ar)) assert.match(v, /[؀-ۿ]/, `ar ${k}`);
  for (const [k, v] of flat(WIDGETS.ru)) assert.match(v, /[Ѐ-ӿ]/, `ru ${k}`);
  for (const l of ["en", "ar", "ru"])
    for (const [k, v] of flat(WIDGETS[l])) {
      assert.equal(/—|!/.test(v), false, `${l} ${k}: no em dash, no exclamation mark`);
      if (k.startsWith("limited") && k !== "limited") assert.match(v, /\{phone\}/, `${l} ${k}`);
    }
});

test("the local host test page: every widget with its fallback link, on its own origin", async () => {
  const site = "http://elite.localhost:3160";
  const page = hostPage(site);
  assert.equal(page.includes("{{SITE}}"), false);
  assert.match(
    page,
    /<script async src="http:\/\/elite\.localhost:3160\/embed\/v1\/loader\.js"><\/script>/,
  );
  for (const w of EMBED_WIDGETS) {
    const blocks = [
      ...page.matchAll(new RegExp(`<academorix-${w}\\b[^>]*>([\\s\\S]*?)</academorix-${w}>`, "g")),
    ];
    assert.ok(blocks.length > 0, w);
    for (const [, inner] of blocks)
      assert.match(inner, /<a href="http:\/\/elite\.localhost:3160\//, w);
  }
  // No real people, numbers or addresses; the site origin is all that is filled in.
  assert.equal(/\w@\w|\+971|\d{3} \d{4}/.test(page), false);
  assert.throws(() => hostPage("not a url"));
  const server = hostServer(site);
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  try {
    const base = `http://127.0.0.1:${server.address().port}`;
    const home = await fetch(`${base}/`);
    assert.equal(home.status, 200);
    assert.equal(await home.text(), page);
    assert.equal((await fetch(`${base}/other`)).status, 404);
  } finally {
    server.close();
  }
});

test("the loader is built from its source: latest 1.x, pinned versions with their integrity", () => {
  const src = read("src", "assets", "embed", "loader.src.js");
  const version = versionOf(src);
  const manifest = JSON.parse(read("public", "embed", "versions.json"));
  assert.equal(manifest.latest, version);
  // Latest is the source without comments; it parses and names its version in one header line.
  assert.equal(loader, serve(src), "run node scripts/build-embed.mjs");
  assert.match(
    loader,
    new RegExp(`^/\\* Academorix widgets loader ${version.replaceAll(".", "\\.")} \\*/\n`),
  );
  // Every pinned version is on disk and its hash is the one the snippet hands out.
  for (const [v, hash] of Object.entries(manifest.versions)) {
    const pinned = read("public", "embed", `v${v}`, "loader.js");
    assert.equal(integrity(pinned), hash, v);
    assert.doesNotThrow(() => new Script(pinned), v);
  }
  assert.ok(manifest.versions[version], "the current version is pinned");
  // A pinned file is never rewritten: the build keeps an existing version's bytes.
  const kept = outputs(src, { [version]: "old bytes" });
  assert.equal(kept.pinned[version], "old bytes");
  assert.match(kept.manifest, new RegExp(integrity("old bytes").replace(/[+/]/g, "\\$&")));
  // WIDGET_LOADER_VERSION in @academorix/domain (Check my site reads `/embed/v<version>/`) names a
  // version that is pinned here; 1.1.0 is the first whose words come from the site's catalogue.
  const domain = readFileSync(
    join(
      SITES,
      "..",
      "..",
      "..",
      "packages",
      "academorix",
      "domain",
      "src",
      "core",
      "site",
      "site-widget-keys.ts",
    ),
    "utf8",
  );
  const named = /WIDGET_LOADER_VERSION = "(\d+\.\d+\.\d+)"/.exec(domain)?.[1];
  assert.ok(named && manifest.versions[named], `the domain names pinned version ${named}`);
  // A pinned file loads with `crossorigin="anonymous"`: the assets answer it with CORS.
  assert.match(read("public", "_headers"), /^\/embed\/\*\n  Access-Control-Allow-Origin: \*$/m);
});

test("a press on a booking button: counted through /~embed/go, never leaving the site", () => {
  const key = `pk_live_ae1_${"k".repeat(32)}`;
  const parent = "https://www.elitesports.example";
  const q = (o) => new URLSearchParams(o);
  assert.deepEqual(embedGoOf(q({ to: "/ar/trial", w: "open-day", key, p: parent })), {
    to: "/ar/trial",
    count: { key, widget: "open-day", parent },
  });
  // Another host, a protocol-relative or backslash path: no redirect at all.
  for (const to of [
    "https://evil.example/",
    "//evil.example",
    "/\\evil.example",
    "trial",
    "",
    "/a b",
  ])
    assert.equal(embedGoOf(q({ to, w: "trial", key, p: parent })), null, to);
  // A bad key, widget or origin still lands, uncounted.
  for (const bad of [
    { key: "pk_live_x" },
    { w: "go" },
    { p: "https://www.elitesports.example/page" },
    { p: "javascript:alert(1)" },
  ])
    assert.equal(embedGoOf(q({ to: "/trial", w: "trial", key, p: parent, ...bad })).count, null);
  assert.equal(
    embedGoHref("/trial", { key, widget: "trial", parent }),
    `/~embed/go?${q({ to: "/trial", w: "trial", key, p: parent })}`,
  );
  assert.equal(embedGoHref("/trial", { key: null, widget: "trial", parent }), "/trial");
  assert.equal(
    embedGoHref("https://book.example/", { key, widget: "trial", parent }),
    "https://book.example/",
  );
  // The route: off with the widgets, a 302 on the same host, the count as "book".
  const route = code(read("src", "app", "embed", "[locale]", "go", "route.ts"));
  assert.match(route, /if \(!widgetsOn\(process\.env\.SITES_WIDGETS\)\)/);
  assert.match(
    route,
    /reportEmbedView\(\s*mode\.baseURL,\s*\{ host, \.\.\.go\.count, event: "book" \},\s*undefined,\s*edgeOf\(req, \{\s*EDGE_WORKER_SHARED_SECRET: process\.env\.EDGE_WORKER_SHARED_SECRET,\s*SITES_FORMS_TOKEN: process\.env\.SITES_FORMS_TOKEN,?\s*\}\),?\s*\)/,
  );
  assert.match(route, /status: 302, headers: \{ \.\.\.NO_STORE, Location: go\.to \}/);
  // A filter chip's render counts as a filter; anything else as a view.
  assert.equal(embedEventOf(q({ by: "filter" })), "filter");
  assert.equal(embedEventOf(q({ by: "book" })), "view");
  assert.match(
    read("src", "worker", "custom-worker.mjs"),
    /event: embedEventOf\(url\.searchParams\)/,
  );
});

test("the frame: every widget's body, the host page's branch, filters and a test key's tag", () => {
  const frameSrc = code(read("src", "components", "site", "widgets", "frame.tsx"));
  assert.match(
    frameSrc,
    /widget === "register"\) body = <RegisterWidgetBody ctx=\{ctx\} query=\{query\} \/>/,
  );
  assert.match(
    frameSrc,
    /widget === "enquiry"\) body = <EnquiryWidgetBody ctx=\{ctx\} query=\{query\} \/>/,
  );
  assert.match(
    frameSrc,
    /s\.kind === "results" \? \(\s*<ResultsBody ctx=\{ctx\} section=\{s\} \/>/,
  );
  assert.match(frameSrc, /!options\.only \|\| i\.branch === options\.only/);
  assert.match(frameSrc, /const keep = \{ \.\.\.frameQuery\(query\), by: "filter" \};/);
  assert.match(frameSrc, /options\.test \? \(\s*<span className="st-testtag">/);
  // Booking buttons go through the counted address; the forms carry the key and the origin.
  const bodies = read("src", "components", "site", "widgets", "bodies.tsx");
  assert.equal((bodies.match(/<WLink\s+book\b/g) ?? []).length, 3);
  assert.match(
    read("src", "components", "site", "booking-forms", "frame.tsx"),
    /\{ ek: ctx\.embed\.key, ep: ctx\.embed\.parent \}/,
  );
  const actions = read("src", "components", "site", "booking-forms", "actions.ts");
  assert.match(actions, /EMBED_KEY\.test\(key\) && parent && refererOrigin\(parent\) === parent/);
  assert.match(actions, /embed: embedOf\(fd\),/);
  for (const l of ["en", "ar", "ru"]) {
    assert.ok(WIDGETS[l].testTag && WIDGETS[l].testLine, l);
    assert.match(WIDGETS[l].title.register, /\{name\}/, l);
  }
});
