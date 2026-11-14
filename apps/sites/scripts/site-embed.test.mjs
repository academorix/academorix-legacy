/**
 * The embeddable widgets on the sites Worker (study 03-embed-widgets, canvas EmbedMap): the path
 * rule, the off switch, the framing rule (unframable unless SITES_EMBED_FRAMING opens it to a local
 * test page), the header exception, the rewrites, the Worker wiring, the frame route, the loader's
 * and the frame script's message rules, the strings and the local host test page.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { Script, createContext } from "node:vm";
import { gzipSync } from "node:zlib";

import nextConfig from "../next.config.mjs";
import {
  EMBED_FRAME_SCRIPT,
  EMBED_LOADER,
  EMBED_WIDGETS,
  embedFramedPolicy,
  embedOptions,
  framingMode,
  isAllowedParent,
  isEmbedPath,
  isEmbedWidget,
  parentOriginFrom,
  renderedParentOrigin,
  widgetsOn,
  withEmbedHeaders,
} from "../lib/embed.ts";
import { WIDGETS } from "../lib/strings/widgets.ts";
import { CONTENT_SECURITY_POLICY, withResponseHeaders } from "../security-headers.mjs";
import { hostPage, hostServer } from "./embed-host.mjs";

const SITES = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const read = (...p) => readFileSync(join(SITES, ...p), "utf8");
const require = createRequire(import.meta.url);
const code = (src) => src.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "");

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
  for (const p of ["/~embed/timetable", "/ar/~embed/trial", "/en/~embed/x", "/ru/~embed/open-day"])
    assert.equal(isEmbedPath(p), true, p);
  for (const p of [
    "/",
    "/~embed",
    "/embed/timetable",
    "/about/~embed/x",
    "/fr/~embed/x",
    "/%7Eembed/x",
    "/~preview/abc",
    "/_/~embed/x",
  ])
    assert.equal(isEmbedPath(p), false, p);
});

test("the display widgets only, and options that fall back instead of failing", () => {
  assert.deepEqual(
    [...EMBED_WIDGETS],
    ["timetable", "programmes", "open-day", "trial", "branches"],
  );
  for (const w of EMBED_WIDGETS) assert.equal(isEmbedWidget(w), true, w);
  for (const w of ["register", "enquiry", "results", "", "TRIAL", "trial/"])
    assert.equal(isEmbedWidget(w), false, w);
  assert.deepEqual(embedOptions({}), { look: "card", theme: "auto", id: null, inDialog: false });
  assert.deepEqual(embedOptions({ look: "Plain", theme: "dark", id: "w12", in: "dialog" }), {
    look: "plain",
    theme: "dark",
    id: "w12",
    inDialog: true,
  });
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
  const layout = read("app", "embed", "[locale]", "[widget]", "layout.tsx");
  const page = read("app", "embed", "[locale]", "[widget]", "page.tsx");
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
  const entry = code(read("custom-worker.mjs"));
  assert.match(entry, /import \{ isEmbedPath, withEmbedHeaders \} from "\.\/lib\/embed\.ts"/);
  const main = entry.slice(entry.indexOf("export default"));
  const first = main.indexOf("openNext.fetch(withoutCredentials(request)");
  const branchAt = main.indexOf("if (isEmbedPath(path))");
  const notFoundAt = main.indexOf("notFoundViewRequest");
  assert.ok(
    first > 0 && branchAt > first && notFoundAt > branchAt,
    "order: fetch, embed, not-found",
  );
  assert.match(
    main.slice(branchAt, notFoundAt),
    /return withEmbedHeaders\(\s*withResponseHeaders\(withoutSetCookie\(res\), env\.ACADEMORIX_APP_ENV\),\s*env\.SITES_EMBED_FRAMING,?\s*\)/,
  );
  // Every other path keeps its headers: the exception is applied nowhere else.
  assert.equal(entry.match(/withEmbedHeaders\(/g)?.length, 1);
  // The shared headers still refuse framing for every path (next dev and static assets too).
  assert.match(CONTENT_SECURITY_POLICY, /frame-ancestors 'none'/);
});

test("the frame route: its own root layout, the published stylesheet, the frame script, noindex", () => {
  const layout = read("app", "embed", "[locale]", "[widget]", "layout.tsx");
  const page = read("app", "embed", "[locale]", "[widget]", "page.tsx");
  const published = read("app", "[locale]", "layout.tsx");
  const sheet = (src) => /const V2_STYLESHEET = "([^"]+)"/.exec(src)?.[1];
  assert.equal(sheet(layout), sheet(published));
  // Not the classic stylesheet: it paints the page and declares a colour scheme.
  assert.equal(/styles\/site\.css|styles\/fonts\.css/.test(layout), false);
  assert.match(layout, /data-parent-origin=\{parent \?\? undefined\}/);
  assert.match(layout, /framingMode\(process\.env\.SITES_EMBED_FRAMING\)/);
  assert.match(layout, /<script defer src=\{EMBED_FRAME_SCRIPT\} \/>/);
  assert.match(layout, /robots: \{ index: false, follow: false \}/);
  assert.equal(EMBED_FRAME_SCRIPT, "/embed/v1/frame.js");
  assert.equal(EMBED_LOADER, "/embed/v1/loader.js");
  // A browser request for anything but a frame is a 404.
  assert.match(page, /if \(dest && dest !== "iframe"\) return null;/);
  // Display only: no widget renders a form or posts anything.
  for (const f of ["bodies.tsx", "common.tsx", "frame.tsx"]) {
    const src = read("components", "site", "widgets", f);
    assert.equal(/<form|method=|action=/i.test(src), false, f);
  }
});

const loader = read("public", "embed", "v1", "loader.js");
const frame = read("public", "embed", "v1", "frame.js");

test("the loader: plain script, small, no cookies, storage or requests of its own", () => {
  assert.doesNotThrow(() => new Script(loader), "parses as a classic script");
  assert.ok(gzipSync(loader).length <= 6_000, `${gzipSync(loader).length} bytes gzipped`);
  const c = code(loader);
  for (const word of [
    "document.cookie",
    "localStorage",
    "sessionStorage",
    "indexedDB",
    "fetch(",
    "XMLHttpRequest",
    "sendBeacon",
    "import(",
    "eval(",
    "new Function",
  ])
    assert.equal(c.includes(word), false, word);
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
    /sandbox: "allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox"/,
  );
  assert.match(c, /referrerpolicy: "strict-origin"/);
  assert.match(c, /allow: "camera 'none'; microphone 'none'; geolocation 'none'; payment 'none'"/);
  assert.match(c, /attachShadow\(\{ mode: "closed" \}\)/);
  // The fallback: the child link (a slot) until ready; a panel after 4 s without an answer.
  assert.match(c, /createElement\("slot"\)/);
  assert.match(c, /const WAIT = 4000;/);
  // Button mode: a native modal dialog, a 44 px close, focus back to the button on close.
  assert.match(c, /dialog\.showModal\(\)/);
  assert.match(c, /width:44px;height:44px/);
  assert.match(c, /addEventListener\("close", function \(\) \{[\s\S]*?open\.focus\(\);/);
  assert.match(c, /if \(e\.target === dialog\) shut\(\);/);
});

test("the loader speaks en, ar and ru with the same keys, for every widget", () => {
  const start = loader.indexOf("const WORDS = ");
  const end = loader.indexOf("const CSS");
  const ctx = createContext({});
  const words = new Script(
    `(${loader
      .slice(start + "const WORDS = ".length, end)
      .trim()
      .replace(/;$/, "")})`,
  ).runInContext(ctx);
  const shape = (o) =>
    JSON.stringify(Object.keys(o).sort()) + JSON.stringify(Object.keys(o.open).sort());
  assert.deepEqual(Object.keys(words).sort(), ["ar", "en", "ru"]);
  for (const l of ["ar", "ru"]) assert.equal(shape(words[l]), shape(words.en), l);
  for (const w of EMBED_WIDGETS)
    for (const l of ["en", "ar", "ru"]) {
      assert.ok(words[l].open[w] && words[l].title[w], `${l} ${w}`);
    }
  for (const v of Object.values(words.ar).flatMap((x) =>
    typeof x === "string" ? [x] : Object.values(x),
  ))
    assert.match(v, /[؀-ۿ]/, v);
  for (const v of Object.values(words.ru).flatMap((x) =>
    typeof x === "string" ? [x] : Object.values(x),
  ))
    assert.match(v, /[Ѐ-ӿ]/, v);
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
