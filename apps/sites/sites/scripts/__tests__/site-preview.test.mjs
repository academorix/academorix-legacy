/**
 * The Website editor's preview on the sites Worker (plan sites-builder-2026-11-12 §10, R1): the
 * path rule, the console-origin check, the header exception (200 only, one origin, never cached
 * or indexed), the Worker wiring that keeps every other path as before, the rewrite, the route's
 * API call (token in a header only) and the bridge's message rules. `smoke:cf` runs the same on
 * the built Worker (scripts/worker-smoke.mjs, "sites (preview)").
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import nextConfig from "../../next.config.mjs";
import {
  framedPolicy,
  isConsoleOrigin,
  isPreviewPath,
  isPreviewToken,
  PREVIEW_BRIDGE,
  renderedConsoleOrigin,
  withPreviewHeaders,
} from "../../src/functions/preview.function.ts";
import {
  CONTENT_SECURITY_POLICY,
  responseHeaders,
  withResponseHeaders,
} from "../../src/functions/security-headers.function.mjs";

const SITES = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const read = (...p) => readFileSync(join(SITES, ...p), "utf8");
const require = createRequire(import.meta.url);
const code = (src) => src.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "");

const STAGING_CONSOLE = "https://staging.console.academorix.com";
const TOKEN = "Zm9vYmFyLXByZXZpZXctaGFuZGxlMTIz";

/** A page as the app renders it: the preview layout writes the console origin on <html>. */
const previewHtml = (origin, body = "<main>draft</main>") =>
  `<!DOCTYPE html><html data-console-origin="${origin}" data-site="v2" lang="en"><head></head><body>${body}</body></html>`;

/** An answer as the Worker has it before the exception: the site's own headers already set. */
const answer = (html, status = 200, appEnv = "staging") =>
  withResponseHeaders(
    new Response(html, { status, headers: { "content-type": "text/html; charset=utf-8" } }),
    appEnv,
  );

test("only /~preview/ right after the host or a language prefix is a preview path", () => {
  for (const p of [
    `/~preview/${TOKEN}`,
    `/~preview/${TOKEN}/about`,
    `/ar/~preview/${TOKEN}`,
    `/en/~preview/${TOKEN}/a/b`,
    `/ru/~preview/x`,
    `/de/~preview/x`,
    `/zh-Hans/~preview/${TOKEN}/about`,
  ])
    assert.equal(isPreviewPath(p), true, p);
  for (const p of [
    "/",
    "/~preview",
    "/en/~preview",
    "/xx/~preview/x",
    "/about/~preview/x",
    "/~previews/x",
    "/%7Epreview/x",
    "/ar/ar/~preview/x",
    "/~not-found",
    "/site-preview/_/x",
  ])
    assert.equal(isPreviewPath(p), false, p);
});

test("a token is URL-safe and long enough to be a minted one; anything else is not asked about", () => {
  assert.equal(TOKEN.length, 32);
  assert.equal(isPreviewToken(TOKEN), true);
  assert.equal(isPreviewToken("a".repeat(32)), true);
  for (const t of [
    "",
    "short",
    "a".repeat(31),
    "a".repeat(33),
    // The editor's long-lived token (43 characters) is never accepted in a URL.
    "a".repeat(43),
    "a".repeat(64),
    `${"a".repeat(30)}.x`,
    `${"a".repeat(30)}/x`,
    null,
    undefined,
  ])
    assert.equal(isPreviewToken(t), false, String(t));
});

test("console origins: exactly this environment's consoles, never a site, a path or a wildcard", () => {
  // Production: the console host and workspace hosts.
  for (const o of [
    "https://console.academorix.com",
    "https://falcons.academorix.com",
    "https://al-nasr-academy.academorix.com",
  ])
    assert.equal(isConsoleOrigin(o, "production"), true, o);
  for (const o of [
    "https://falcons.sites.academorix.com",
    "https://sites.academorix.com",
    "https://sites-staging.academorix.com",
    // ACA-2171: a staging academy site, one label under the zone; never a console.
    "https://falcons-sites-staging.academorix.com",
    // The sites' own domain (ACA-2095): never a console.
    "https://academorix.site",
    "https://falcons.academorix.site",
    "https://support-staging.academorix.com",
    "https://api.academorix.com",
    "https://auth.academorix.com",
    "https://academorix.com",
    // The retired app. host (owner 25 Nov): it only 301s to console., so it frames nothing.
    "https://app.academorix.com",
    "https://console.academorix.com/",
    "https://console.academorix.com/website",
    "https://CONSOLE.academorix.com",
    "https://console.academorix.com:8443",
    "http://console.academorix.com",
    "https://console.academorix.com.evil.example",
    "https://evil.example",
    "https://user@console.academorix.com",
    STAGING_CONSOLE,
    "http://localhost:3200",
    "*",
    "null",
    "",
    null,
    undefined,
  ])
    assert.equal(isConsoleOrigin(o, "production"), false, String(o));
  assert.equal(isConsoleOrigin("https://console.academorix.com", "prod"), true);
  assert.equal(isConsoleOrigin("https://app.academorix.com", "prod"), false);
  // Staging: the one staging console host. academorix.online is the staging academy-website apex
  // (25 Nov), so a site host there can never frame a preview.
  assert.equal(isConsoleOrigin(STAGING_CONSOLE, "staging"), true);
  for (const o of [
    "https://app.academorix.online",
    "https://console.academorix.online",
    "https://falcons.academorix.online",
    "https://app.academorix.com",
    "https://falcons.academorix.com",
    "https://falcons.sites.academorix.online",
    "https://sites.academorix.online",
    "https://falcons.academorix.site",
    "https://academorix.site",
    "https://api.academorix.online",
    "https://x.staging.console.academorix.com",
    "http://localhost:3200",
  ])
    assert.equal(isConsoleOrigin(o, "staging"), false, o);
  // Development: a local port only.
  assert.equal(isConsoleOrigin("http://localhost:3200", "development"), true);
  assert.equal(isConsoleOrigin("http://localhost:4200", undefined), true);
  for (const o of [
    "http://localhost",
    "https://localhost:3200",
    STAGING_CONSOLE,
    "http://127.0.0.1:3200",
    "http://10.0.0.2:3200",
  ])
    assert.equal(isConsoleOrigin(o, "development"), false, o);
});

test("the console origin is read from the <html> start tag only", () => {
  assert.equal(renderedConsoleOrigin(previewHtml(STAGING_CONSOLE)), STAGING_CONSOLE);
  assert.equal(renderedConsoleOrigin('<!DOCTYPE html><html lang="en"><body></body></html>'), null);
  // Content can't forge it: React escapes quotes in text, and only the <html> tag is read.
  const forged =
    `<!DOCTYPE html><html lang="en"><body><p>data-console-origin=&quot;https://evil.example&quot;</p>` +
    `<div data-console-origin="https://evil.example"></div></body></html>`;
  assert.equal(renderedConsoleOrigin(forged), null);
  // The flight payload repeats it as JSON, never as an attribute.
  assert.equal(
    renderedConsoleOrigin(
      `<html lang="en"><script>{"data-console-origin":"https://evil.example"}</script>`,
    ),
    null,
  );
});

test("framedPolicy opens frame-ancestors to the one origin and touches nothing else", () => {
  const framed = framedPolicy(CONTENT_SECURITY_POLICY, STAGING_CONSOLE);
  assert.equal(
    framed,
    CONTENT_SECURITY_POLICY.replace("frame-ancestors 'none'", `frame-ancestors ${STAGING_CONSOLE}`),
  );
  assert.equal(framed.split("; ").length, CONTENT_SECURITY_POLICY.split("; ").length);
  assert.ok(framed.includes("connect-src 'self'"));
  assert.ok(framed.includes("script-src 'self' 'unsafe-inline'"));
  // An unknown policy shape is never opened.
  assert.equal(framedPolicy("default-src 'self'", STAGING_CONSOLE), null);
  assert.equal(framedPolicy(null, STAGING_CONSOLE), null);
});

test("R1: a 200 preview is framable by its console origin only, never cached or indexed", async () => {
  const res = await withPreviewHeaders(answer(previewHtml(STAGING_CONSOLE)), "staging");
  assert.equal(res.status, 200);
  assert.equal(
    res.headers.get("content-security-policy"),
    CONTENT_SECURITY_POLICY.replace("frame-ancestors 'none'", `frame-ancestors ${STAGING_CONSOLE}`),
  );
  assert.equal(res.headers.get("x-frame-options"), null);
  assert.equal(res.headers.get("cache-control"), "no-store");
  assert.equal(res.headers.get("x-robots-tag"), "noindex, nofollow");
  // The URL carries the view handle, so a preview page sends no Referer (review L3).
  assert.equal(res.headers.get("referrer-policy"), "no-referrer");
  // The other headers stay as on every answer.
  for (const name of ["Strict-Transport-Security", "X-Content-Type-Options"])
    assert.equal(res.headers.get(name), responseHeaders("staging")[name], name);
  assert.equal(await res.text(), previewHtml(STAGING_CONSOLE));
});

test("R1: noindex even in production, where pages are otherwise indexable", async () => {
  const origin = "https://falcons.academorix.com";
  const res = await withPreviewHeaders(
    answer(previewHtml(origin), 200, "production"),
    "production",
  );
  assert.equal(res.headers.get("x-robots-tag"), "noindex, nofollow");
  assert.match(
    res.headers.get("content-security-policy"),
    /frame-ancestors https:\/\/falcons\.academorix\.com(;|$)/,
  );
});

test("R1: no exception for any status but 200 (an unknown or ended token is a plain 404)", async () => {
  for (const status of [404, 500, 301, 308, 204]) {
    const before = answer(status === 204 ? null : previewHtml(STAGING_CONSOLE), status);
    const after = await withPreviewHeaders(before, "staging");
    assert.equal(after, before, String(status));
    assert.equal(after.headers.get("content-security-policy"), CONTENT_SECURITY_POLICY);
    assert.equal(after.headers.get("x-frame-options"), "DENY");
  }
});

test("R1: a 200 without a valid console origin stays unframable", async () => {
  for (const html of [
    previewHtml("https://evil.example"),
    previewHtml("*"),
    previewHtml("https://falcons.sites-staging.academorix.com"),
    previewHtml("https://falcons-sites-staging.academorix.com"),
    previewHtml("https://falcons.academorix.online"),
    previewHtml("https://console.academorix.com"), // production's console, but this is staging
    '<!DOCTYPE html><html lang="en"><body></body></html>',
  ]) {
    const res = await withPreviewHeaders(answer(html), "staging");
    assert.equal(res.headers.get("content-security-policy"), CONTENT_SECURITY_POLICY, html);
    assert.equal(res.headers.get("x-frame-options"), "DENY", html);
    assert.equal(res.headers.get("cache-control"), "no-store", html);
    assert.equal(res.headers.get("x-robots-tag"), "noindex, nofollow", html);
  }
});

test("the Worker sends preview paths to their own branch and every other path as before", () => {
  const entry = code(read("src", "worker", "custom-worker.mjs"));
  // isConsoleOrigin too: the widget frames' set-up preview (src/functions/embed.function.ts mayFrame).
  assert.match(
    entry,
    /import \{\s*(?:isConsoleOrigin,\s*)?isPreviewPath,\s*withPreviewHeaders,?\s*\} from "\.\.\/functions\/preview\.function\.ts"/,
  );
  // One fetch for every path, always through the credential-stripping wrapper.
  assert.equal(
    entry.match(/openNext\.fetch\(withoutCredentials\(request\), env, ctx\)/g)?.length,
    1,
  );
  const main = entry.slice(entry.indexOf("export default"));
  const first = main.indexOf("openNext.fetch(withoutCredentials(request)");
  const branchAt = main.indexOf("if (isPreviewPath(path))");
  const notFoundAt = main.indexOf("notFoundViewRequest");
  // The preview branch is taken right after that fetch, before any not-found view (it would draw
  // the published site), and returns with the exception headers on top of the usual ones.
  assert.ok(
    first > 0 && branchAt > first && notFoundAt > branchAt,
    "order: fetch, preview, not-found",
  );
  const branch = main.slice(branchAt, notFoundAt);
  assert.match(
    branch,
    /return withPreviewHeaders\(\s*withResponseHeaders\(withoutSetCookie\(res\), env\.ACADEMORIX_APP_ENV, path\),\s*env\.ACADEMORIX_APP_ENV,?\s*\)/,
  );
  assert.equal(/console\./.test(entry), false);
  // Every other path ends exactly as before, without the preview headers.
  const rest = main.slice(notFoundAt);
  assert.match(
    rest,
    /return withResponseHeaders\(withoutSetCookie\(res\), env\.ACADEMORIX_APP_ENV, path\);/,
  );
  assert.equal(/withPreviewHeaders/.test(rest), false);
});

/**
 * Where an address ends up after the beforeFiles rewrites, applied as Next and OpenNext apply them:
 * EVERY matching rule in turn, each on the previous rule's output (OpenNext's
 * handleBeforeFilesRewrites; Next's resolve-routes gives beforeFiles rules no `check`). Matching
 * uses Next's own path-to-regexp with the options of its buildCustomRoute.
 */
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

test("the rewrites send a preview address to the preview route and every other one as before", async () => {
  for (const [from, to] of [
    // The preview, with and without a language prefix and a page path.
    [`/~preview/${TOKEN}`, `/site-preview/_/${TOKEN}`],
    [`/~preview/${TOKEN}/about/team`, `/site-preview/_/${TOKEN}/about/team`],
    [`/ar/~preview/${TOKEN}`, `/site-preview/ar/${TOKEN}`],
    [`/ru/~preview/${TOKEN}/about`, `/site-preview/ru/${TOKEN}/about`],
    // The published site, exactly as before the preview existed.
    ["/", "/_"],
    ["/about", "/_/about"],
    ["/about/coaches", "/_/about/coaches"],
    ["/ar", "/ar"],
    ["/ar/about", "/ar/about"],
    ["/api/revalidate", "/api/revalidate"],
    // The route's own folder is an ordinary (missing) site page when visited directly, and an
    // encoded `~` is not the preview.
    ["/site-preview/_/x", "/_/site-preview/_/x"],
    ["/%7Epreview/x", "/_/%7Epreview/x"],
    ["/about/~preview/x", "/_/about/~preview/x"],
  ])
    assert.equal(await rewritten(from), to, from);
});

test("the route asks the API with the token in X-Preview-Token only, never cached", () => {
  const lib = code(read("src", "functions", "preview-site.function.ts"));
  const call = lib.slice(lib.indexOf("await fetch("), lib.indexOf("if (res.status === 404)"));
  assert.match(call, /\/sites\/preview\?host=\$\{encodeURIComponent\(host\)\}`/);
  assert.match(call, /"X-Preview-Token": token/);
  assert.match(call, /cache: "no-store"/);
  assert.equal(/token=|\$\{token\}|credentials|cookie|authorization/i.test(call), false);
  // A malformed token never reaches the API; the console origin is re-checked here too.
  assert.match(lib, /!isPreviewToken\(token\)\) return null/);
  assert.match(lib, /isConsoleOrigin\(raw\.consoleOrigin, process\.env\.ACADEMORIX_APP_ENV\)/);
});

test("the preview layout draws the draft like the published v2 layout, plus the bridge", () => {
  const layout = read("src", "app", "site-preview", "[locale]", "[token]", "layout.tsx");
  const published = read("src", "app", "[locale]", "layout.tsx");
  const sheet = (src) => /const V2_STYLESHEET = "([^"]+)"/.exec(src)?.[1];
  assert.ok(sheet(published));
  assert.equal(sheet(layout), sheet(published), "the preview links the published v2 stylesheet");
  assert.match(layout, /data-console-origin=\{preview\.consoleOrigin\}/);
  assert.match(layout, /<script defer src=\{PREVIEW_BRIDGE\} \/>/);
  assert.match(layout, /robots: \{ index: false, follow: false \}/);
  assert.equal(PREVIEW_BRIDGE, "/preview-bridge.js");
  // The page uses the published components, never a fork.
  const page = read("src", "app", "site-preview", "[locale]", "[token]", "[[...path]]", "page.tsx");
  assert.match(page, /import \{ AcademyPage \} from "@\/src\/components\/site\/page"/);
  // A published page never loads the bridge or names a console.
  for (const f of [
    ["src", "app", "[locale]", "layout.tsx"],
    ["src", "app", "[locale]", "[[...path]]", "page.tsx"],
    ["src", "components", "site", "page.tsx"],
    ["src", "components", "site", "frame.tsx"],
    ["src", "components", "site", "kit.tsx"],
  ])
    assert.equal(/preview-bridge|data-console-origin/.test(read(...f)), false, f.join("/"));
});

test("the bridge: one origin, ids only, sections compared as text, no selector from a message", () => {
  const src = code(read("public", "preview-bridge.js"));
  assert.match(src, /getAttribute\("data-console-origin"\)/);
  assert.match(src, /event\.origin !== consoleOrigin/);
  assert.match(src, /event\.source !== editor/);
  // Every postMessage names the console origin; never "*".
  const posts = [...src.matchAll(/postMessage\(([^)]*)\)/g)].map((m) => m[1]);
  assert.ok(posts.length > 0);
  for (const args of posts) assert.match(args, /, consoleOrigin$/);
  assert.equal(/["']\*["']\s*\)/.test(src.replace('consoleOrigin === "*"', "")), false);
  // Only fixed selectors: no concatenation or template inside a query.
  for (const m of src.matchAll(/(querySelector(?:All)?|closest)\(([^)]*)\)/g))
    assert.match(m[2], /^"[^"+`$]*"$/, m[0]);
  assert.match(src, /getAttribute\("data-section"\) === id/);
  // Messages out carry a type and an id, nothing read from the page's text.
  assert.equal(
    /textContent|innerText|innerHTML|outerHTML|insertAdjacentHTML|eval\(|new Function/.test(
      src.replace("style.textContent =", ""),
    ),
    false,
  );
  assert.match(src, /const message = \{ source: FROM, type: type \};/);
});

test("the bridge speaks the console's message shapes (website-model.ts) and its section-id rule", () => {
  const src = code(read("public", "preview-bridge.js"));
  const model = read(
    "..",
    "..",
    "academorix",
    "console",
    "src",
    "components",
    "website",
    "website-model.ts",
  );
  // Who is who: the console sends "academorix-editor" and accepts only "academorix-preview".
  assert.match(src, /const FROM = "academorix-preview";/);
  assert.match(src, /const TO = "academorix-editor";/);
  assert.match(model, /source: "academorix-editor"; type: "select"; sectionId: string \| null/);
  // No reload message any more: the console loads a fresh handle instead (review H1).
  assert.doesNotMatch(model, /type: "reload"/);
  assert.match(model, /d\.source !== "academorix-preview"/);
  assert.match(model, /d\.type === "select" && typeof d\.sectionId === "string"/);
  // Editor → preview: select (null clears); preview → editor: ready and select.
  assert.match(src, /data\.type === "select"/);
  assert.match(src, /const id = asId\(data\.sectionId\);\s*const selected = select\(id\);/);
  assert.doesNotMatch(src, /window\.location\.reload\(\)/);
  assert.match(src, /send\("select", id\)/);
  assert.match(src, /send\("ready"\)/);
  // Escape inside the frame goes to the console as the bare type (through the same `send`, so the
  // same one origin): nothing of the key, the target or the page rides with it.
  assert.match(
    src,
    /addEventListener\("keydown", function \(event\) \{\s*if \(event\.key !== "Escape" \|\| event\.defaultPrevented \|\| event\.isComposing\) return;\s*send\("academorix:escape"\);\s*\}\);/,
  );
  // Co-editing marks (lead decision A3, additive): the console's "editing" message (section id,
  // the first member's cast id, the editor's sentence): the sentence as a text node, the face as
  // the console's own /cast/<id>.webp head, never letters (a person never gets initials, ui.md J);
  // an empty list clears them.
  assert.match(src, /else if \(data\.type === "editing"\) coedit\(data\.marks\);/);
  assert.match(model, /type: "editing"; marks: PreviewEditingMark\[\]/);
  assert.match(src, /tag\.appendChild\(document\.createTextNode\(label\)\);/);
  assert.match(src, /const CAST = \/\^\[a-z0-9\]\+\(\?:-\[a-z0-9\]\+\)\*\$\/;/);
  assert.match(src, /new URL\("\/cast\/" \+ cast \+ "\.webp", consoleOrigin\)/);
  assert.match(src, /img\.alt = "";/);
  assert.doesNotMatch(src, /m\.initials|INITIALS|pv-ini/);
  assert.match(src, /const id = m && asId\(m\.sectionId\);/);
  assert.match(src, /message\.sectionId = sectionId/);
  // The editor sends a selection only when it changes, so the outline survives a reload in the
  // page's own history entry (never storage), checked as an id again when read back.
  assert.match(src, /history\.replaceState\(\{ previewSelected: id \}, ""\)/);
  assert.match(src, /asId\(state\.previewSelected\)/);
  assert.equal(/localStorage|sessionStorage|indexedDB|document\.cookie/.test(src), false);
  // One section-id rule on all three sides.
  const rule = "/^[a-z0-9_-]{2,24}$/";
  assert.ok(src.includes(`const SECTION_ID = ${rule};`), "bridge");
  assert.ok(model.includes(`const SECTION_ID = ${rule};`), "console");
  assert.ok(
    read(
      "..",
      "..",
      "..",
      "packages",
      "academorix",
      "domain",
      "src",
      "core",
      "site",
      "site-v2.ts",
    ).includes(`const ID = ${rule};`),
    "domain",
  );
});
