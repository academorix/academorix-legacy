/**
 * ADR-0021 §4 (interim apex under academorix.com): the console session cookie is sent to
 * `<slug>.sites.academorix.com`, so the sites Worker drops Cookie and Authorization at its edge
 * and nothing in the app reads, forwards, logs or caches by them.
 */
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import * as edge from "../../src/functions/edge-request.function.ts";
import {
  CREDENTIAL_HEADERS,
  headersToDrop,
  keepsAuthorization,
  withoutCredentials,
  withoutSetCookie,
} from "../../src/functions/edge-request.function.ts";
import {
  CONTENT_SECURITY_POLICY,
  SECURITY_HEADERS,
  responseHeaders,
  withResponseHeaders,
} from "../../src/functions/security-headers.function.mjs";
import { edgeBehaviourProblems, workerEntryProblems } from "../check-worker-entry.mjs";

const SITES = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const read = (...p) => readFileSync(join(SITES, ...p), "utf8");
const walk = (dir) =>
  readdirSync(join(SITES, dir)).flatMap((f) => {
    const rel = join(dir, f);
    return statSync(join(SITES, rel)).isDirectory() ? walk(rel) : [rel];
  });
const code = (src) => src.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "");

const SESSION = "__Secure-better-auth.session_token=abc; amx_ad=1";

test("a page request loses Cookie and Authorization before the app sees it", () => {
  const req = new Request("https://falcons.sites.academorix.com/programs", {
    headers: { cookie: SESSION, authorization: "Bearer user-token", "accept-language": "ar" },
  });
  const out = withoutCredentials(req);
  assert.equal(out.headers.get("cookie"), null);
  assert.equal(out.headers.get("authorization"), null);
  // Everything else is untouched: same URL, method and other headers.
  assert.equal(out.url, req.url);
  assert.equal(out.method, "GET");
  assert.equal(out.headers.get("accept-language"), "ar");
  assert.deepEqual([...CREDENTIAL_HEADERS], ["cookie", "authorization"]);
});

test("robots.txt, the sitemap and assets lose them too", () => {
  for (const path of ["/robots.txt", "/sitemap.xml", "/_next/static/x.css", "/ar", "/"])
    assert.deepEqual(headersToDrop("GET", path), ["cookie", "authorization"], path);
});

test("only the publish purge keeps Authorization, and never Cookie", () => {
  assert.equal(keepsAuthorization("POST", "/api/revalidate"), true);
  assert.equal(keepsAuthorization("post", "/api/revalidate/"), true);
  assert.equal(keepsAuthorization("GET", "/api/revalidate"), false);
  assert.equal(keepsAuthorization("POST", "/api/revalidate/extra"), false);
  assert.equal(keepsAuthorization("POST", "/programs"), false);
  const purge = withoutCredentials(
    new Request("https://sites.example/api/revalidate", {
      method: "POST",
      headers: {
        cookie: SESSION,
        authorization: "Bearer purge",
        "content-type": "application/json",
      },
      body: "{}",
    }),
  );
  assert.equal(purge.headers.get("authorization"), "Bearer purge");
  assert.equal(purge.headers.get("cookie"), null);
});

test("a request without credentials is passed on as it is", () => {
  const req = new Request("https://falcons.sites.academorix.com/");
  assert.equal(withoutCredentials(req), req);
});

test("no response sets a cookie", () => {
  const res = withoutSetCookie(
    new Response("ok", { headers: { "set-cookie": "a=1; Domain=academorix.com", "x-keep": "1" } }),
  );
  assert.equal(res.headers.get("set-cookie"), null);
  assert.equal(res.headers.get("x-keep"), "1");
  const plain = new Response("ok");
  assert.equal(withoutSetCookie(plain), plain);
});

test("the Worker entry is the credential-stripping wrapper in every environment (review S3)", () => {
  const wrangler = read("wrangler.jsonc");
  const entry = read("src", "worker", "custom-worker.mjs");
  assert.deepEqual(workerEntryProblems(wrangler, entry), []);
  // The gate catches the ways a deploy could lose the wrapper.
  assert.notDeepEqual(
    workerEntryProblems(
      wrangler.replace('"src/worker/custom-worker.mjs"', '".open-next/worker.js"'),
      entry,
    ),
    [],
  );
  // An environment that names its own entry must name the wrapper too.
  const stagingOwn = wrangler.replace(
    '"name": "academorix-sites-staging",',
    '"name": "academorix-sites-staging", "main": ".open-next/worker.js",',
  );
  assert.notEqual(stagingOwn, wrangler);
  assert.notDeepEqual(workerEntryProblems(stagingOwn, entry), []);
  assert.notDeepEqual(
    workerEntryProblems(wrangler, entry.replace("withoutCredentials(request)", "request")),
    [],
  );
  assert.notDeepEqual(workerEntryProblems(wrangler.replace(/"main"[^\n]*/, ""), entry), []);
  assert.match(code(entry), /export \* from "\.\.\/\.\.\/\.open-next\/worker\.js"/);
  // The Worker build runs the gate first, so a deploy without the wrapper fails.
  const pkg = JSON.parse(read("package.json"));
  assert.match(pkg.scripts["build:cf"], /^node (?:--\S+ )*scripts\/check-worker-entry\.mjs && /);
});

test("the build gate checks what the edge helpers do, not what they are called (review R3)", () => {
  assert.deepEqual(edgeBehaviourProblems(edge), []);
  // A pass-through under the right name is caught.
  const passThrough = edgeBehaviourProblems({ ...edge, withoutCredentials: (req) => req });
  assert.ok(passThrough.some((p) => /keeps Cookie/.test(p)));
  assert.ok(passThrough.some((p) => /keeps Authorization/.test(p)));
  // Dropping only one of the two is caught.
  const cookieOnly = edgeBehaviourProblems({
    ...edge,
    withoutCredentials: (req) => {
      const headers = new Headers(req.headers);
      headers.delete("cookie");
      return new Request(req, { headers });
    },
  });
  assert.ok(cookieOnly.some((p) => /GET \/ keeps Authorization/.test(p)));
  assert.equal(
    cookieOnly.some((p) => /keeps Cookie/.test(p)),
    false,
  );
  // A purge rule that is too wide (any path starting with it, any method) is caught.
  const wide = edgeBehaviourProblems({
    ...edge,
    withoutCredentials: (req) => {
      const headers = new Headers(req.headers);
      headers.delete("cookie");
      if (!new URL(req.url).pathname.startsWith("/api/revalidate")) headers.delete("authorization");
      return new Request(req, { headers });
    },
  });
  assert.ok(wide.some((p) => /GET \/api\/revalidate keeps Authorization/.test(p)));
  assert.ok(wide.some((p) => /POST \/api\/revalidate\/extra keeps Authorization/.test(p)));
  // Stripping the purge's own token, or leaving Set-Cookie, is caught too.
  const noPurge = edgeBehaviourProblems({
    ...edge,
    withoutCredentials: (req) => {
      const headers = new Headers(req.headers);
      headers.delete("cookie");
      headers.delete("authorization");
      return new Request(req, { headers });
    },
  });
  assert.ok(noPurge.some((p) => /loses Authorization/.test(p)));
  assert.ok(
    edgeBehaviourProblems({ ...edge, withoutSetCookie: (res) => res }).some((p) =>
      /keeps Set-Cookie/.test(p),
    ),
  );
  assert.notDeepEqual(edgeBehaviourProblems({}), []);
});

test("every answer carries a CSP that keeps a page from calling the API (review S1)", () => {
  for (const part of [
    "default-src 'self'",
    "connect-src 'self'",
    "form-action 'self'",
    "base-uri 'none'",
    "object-src 'none'",
    "frame-ancestors 'none'",
  ])
    assert.ok(CONTENT_SECURITY_POLICY.split("; ").includes(part), part);
  // No source list opens another origin to scripts, connections or forms.
  for (const d of ["script-src", "connect-src", "form-action", "default-src", "font-src"]) {
    const list = CONTENT_SECURITY_POLICY.split("; ").find((p) => p.startsWith(`${d} `));
    assert.ok(list, d);
    assert.equal(/https?:|\*/.test(list), false, list);
  }
  // What the pages really load: academy images over https, the inline brand colour, Next's inline data.
  assert.match(CONTENT_SECURITY_POLICY, /img-src 'self' https: data:/);
  assert.match(CONTENT_SECURITY_POLICY, /style-src 'self' 'unsafe-inline'/);
  assert.match(CONTENT_SECURITY_POLICY, /script-src 'self' 'unsafe-inline'/);
  assert.match(SECURITY_HEADERS["Strict-Transport-Security"], /^max-age=\d{8,}/);
  assert.equal(SECURITY_HEADERS["X-Content-Type-Options"], "nosniff");
  // Powerful features off, and no window that opened a page keeps a handle on it (audit w12).
  for (const f of ["camera", "microphone", "geolocation", "payment"])
    assert.match(SECURITY_HEADERS["Permissions-Policy"], new RegExp(`${f}=\\(\\)`), f);
  assert.equal(SECURITY_HEADERS["Cross-Origin-Opener-Policy"], "same-origin");
});

test("the Worker sets the headers on every answer; noindex outside production (review C4)", () => {
  const page = new Response("ok", { status: 404, headers: { "x-keep": "1" } });
  const staging = withResponseHeaders(page, "staging");
  assert.equal(staging.status, 404);
  assert.equal(staging.headers.get("x-keep"), "1");
  assert.equal(staging.headers.get("content-security-policy"), CONTENT_SECURITY_POLICY);
  assert.equal(staging.headers.get("x-robots-tag"), "noindex, nofollow");
  for (const env of ["staging", "development", "", undefined])
    assert.equal(responseHeaders(env)["X-Robots-Tag"], "noindex, nofollow", String(env));
  const prod = withResponseHeaders(new Response("ok"), "production");
  assert.equal(prod.headers.get("x-robots-tag"), null);
  assert.equal(prod.headers.get("strict-transport-security"), "max-age=31536000");
  assert.match(
    code(read("src", "worker", "custom-worker.mjs")),
    /withResponseHeaders\(withoutSetCookie\(res\), env\.ACADEMORIX_APP_ENV, path\)/,
  );
});

test("pages and static assets get the same headers", () => {
  const config = read("next.config.mjs");
  assert.match(config, /Object\.entries\(SECURITY_HEADERS\)/);
  // Assets are answered before the Worker: public/_headers repeats the values for every path.
  const file = read("public", "_headers");
  assert.match(file, /^\/\*$/m);
  for (const name of [
    "X-Content-Type-Options",
    "Strict-Transport-Security",
    "Referrer-Policy",
    "X-Frame-Options",
    "Permissions-Policy",
    "Cross-Origin-Opener-Policy",
  ])
    assert.ok(file.includes(`  ${name}: ${SECURITY_HEADERS[name]}`), name);
  // Assets are the frame's own files (never academy content): not listed in search in any
  // environment, so staging assets are covered without a per-environment file (review R6).
  assert.ok(file.includes("  X-Robots-Tag: noindex"));
});

test("the app itself never reads a cookie, and reads Authorization only for the purge", () => {
  const sources = ["src"].flatMap(walk).filter((f) => /\.tsx?$/.test(f));
  for (const f of sources) {
    if (f === join("src", "functions", "edge-request.function.ts")) continue;
    const src = code(read(f));
    assert.equal(
      /cookies\(\)|["'`]cookie["'`]|set-cookie/i.test(src),
      false,
      `${f} reads a cookie`,
    );
    if (f !== join("src", "app", "api", "revalidate", "route.ts"))
      assert.equal(/authorization/i.test(src), false, `${f} reads Authorization`);
    assert.equal(/console\.(log|info|warn|error|debug)/.test(src), false, `${f} logs`);
  }
});

test("the API lookup forwards the host and the visitor IP only", () => {
  const lib = code(read("src", "functions", "site.function.ts"));
  const call = lib.slice(lib.indexOf("await fetch("), lib.indexOf("if (res.status === 404)"));
  // The visitor IP goes only with the Worker's edge proof: the API trusts X-Forwarded-For only
  // with it (without it, it limits by the Worker's own address), and a redirect never carries it.
  assert.match(
    call,
    /headers:\s*ip && proof \? \{ "X-Forwarded-For": ip, "X-Academorix-Edge-Proof": proof \} : undefined/,
  );
  assert.match(call, /redirect: "manual"/);
  assert.equal(/credentials|cookie|authorization/i.test(call), false);
  // The cached answer is keyed by the host and its tag, never by anything the visitor sent: not
  // Next's fetch cache (it keys on the request headers, so the visitor's X-Forwarded-For would
  // split it per visitor) but a host-keyed cache around the call.
  assert.equal(/\bnext:\s*\{|\bcache:/.test(call), false);
  assert.match(
    lib,
    /\["sites-resolve", origin, host\],\s*\{ revalidate: REVALIDATE_SECONDS, tags: \[siteTag\(host\), WORDS_TAG\] \}/,
  );
});

test("slug hosts under academorix.com reach this Worker, not the console's wildcard", () => {
  const wrangler = code(read("wrangler.jsonc"));
  assert.match(
    wrangler,
    /\{\s*"pattern":\s*"\*\.sites\.academorix\.com\/\*",\s*"zone_name":\s*"academorix\.com"\s*\}/,
  );
  // Staging slug hosts come through the edge Worker (ACA-2088): it owns the route and reaches this
  // Worker by service binding, so staging declares no route of its own. ACA-2171: the single-level
  // `<slug>-sites-staging.academorix.com` (Universal SSL covers it), never the two-level host.
  assert.match(
    read("../../../workers/platform/edge/src/functions/owned.function.ts"),
    /"\*-sites-staging\.academorix\.com\/\*"/,
  );
  assert.equal(/"\*[.-]sites-staging\.academorix\.com\/\*"/.test(wrangler), false);
  // staging-aws: its own zone, never production's or staging's.
  assert.match(
    wrangler,
    /\{\s*"pattern":\s*"\*\.sites\.academorix\.online\/\*",\s*"zone_name":\s*"academorix\.online"\s*\}/,
  );
  const staging = wrangler.slice(wrangler.indexOf('"staging"'));
  assert.equal(
    /"\*\.sites\.academorix\.com\/\*"/.test(staging),
    false,
    "staging has no production route",
  );
});

test("a 404 page is filled with the server-rendered not-found view, in the visited language", async () => {
  const host = "https://falcons.sites.academorix.com";
  const view = (path, init) => edge.notFoundViewRequest(new Request(`${host}${path}`, init));
  // The visited path (without its language) rides along as `from`, so a page the site still
  // explains (a programme taken off the website) keeps its body under the 404.
  assert.equal(view("/nope").url, `${host}/~not-found?from=%2Fnope`);
  assert.equal(view("/ar/nope/deeper").url, `${host}/ar/~not-found?from=%2Fnope%2Fdeeper`);
  assert.equal(view("/ru").url, `${host}/ru/~not-found`);
  assert.equal(
    view("/arena").url,
    `${host}/~not-found?from=%2Farena`,
    "a path that only starts like a language",
  );
  // Nothing else of the visit: no cookie, no authorization, none of its query.
  const withCreds = view("/nope?x=1", { headers: { cookie: SESSION, authorization: "Bearer t" } });
  assert.equal(withCreds.headers.get("cookie"), null);
  assert.equal(withCreds.headers.get("authorization"), null);
  assert.equal(new URL(withCreds.url).search, "?from=%2Fnope");
  assert.equal(new URL(view(`/${"x".repeat(240)}`).url).search, "", "a long path is left out");
  // Not a page a person asked for: no view.
  for (const [path, init] of [
    ["/favicon.ico"],
    ["/_next/static/x.js"],
    ["/api/revalidate"],
    ["/nope", { method: "POST" }],
    ["/~not-found"],
    ["/ar/~not-found"],
  ])
    assert.equal(view(path, init), null, path);

  assert.equal(edge.isNotFoundViewPath("/~not-found"), true);
  assert.equal(edge.isNotFoundViewPath("/ru/~not-found/"), true);
  assert.equal(edge.isNotFoundViewPath("/programs"), false);

  // The view's HTML with the 404 status; anything else keeps the original answer.
  const original = new Response("", { status: 404, headers: { "content-type": "text/html" } });
  const html = new Response("<h1>Page not found</h1>", {
    headers: { "content-type": "text/html; charset=utf-8" },
  });
  const filled = edge.asNotFound(original, html);
  assert.equal(filled.status, 404);
  assert.equal(await filled.text(), "<h1>Page not found</h1>");
  assert.equal(filled.headers.get("cache-control"), "no-store");
  assert.equal(edge.asNotFound(original, null), original);
  assert.equal(edge.asNotFound(original, new Response("", { status: 404 })), original);
  assert.equal(
    edge.asNotFound(
      original,
      new Response("{}", { headers: { "content-type": "application/json" } }),
    ),
    original,
  );
  const entry = code(read("src", "worker", "custom-worker.mjs"));
  assert.match(
    entry,
    /if \(res\.status === 404\) \{\s*const view = notFoundViewRequest\(request\);/,
  );
  assert.match(entry, /res\.status === 200 && isNotFoundViewPath\(/);
  // The same constant on both sides of the Worker boundary.
  assert.match(
    read("src", "functions", "site-url.function.ts"),
    /NOT_FOUND_VIEW_PATH = "\/~not-found"/,
  );
  assert.match(
    read("src", "functions", "edge-request.function.ts"),
    /NOT_FOUND_VIEW = "\/~not-found"/,
  );
});
