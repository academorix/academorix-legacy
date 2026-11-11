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

import {
  CREDENTIAL_HEADERS,
  headersToDrop,
  keepsAuthorization,
  withoutCredentials,
  withoutSetCookie,
} from "../lib/edge-request.ts";

const SITES = resolve(dirname(fileURLToPath(import.meta.url)), "..");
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

test("the Worker entry applies the edge step in front of OpenNext", () => {
  const wrangler = code(read("wrangler.jsonc"));
  assert.match(wrangler, /"main"\s*:\s*"custom-worker\.mjs"/);
  const entry = code(read("custom-worker.mjs"));
  assert.match(entry, /openNext\.fetch\(withoutCredentials\(request\), env, ctx\)/);
  assert.match(entry, /withoutSetCookie\(/);
  assert.match(entry, /export \* from "\.\/\.open-next\/worker\.js"/);
});

test("the app itself never reads a cookie, and reads Authorization only for the purge", () => {
  const sources = ["app", "components", "lib"].flatMap(walk).filter((f) => /\.tsx?$/.test(f));
  for (const f of sources) {
    if (f === join("lib", "edge-request.ts")) continue;
    const src = code(read(f));
    assert.equal(
      /cookies\(\)|["'`]cookie["'`]|set-cookie/i.test(src),
      false,
      `${f} reads a cookie`,
    );
    if (f !== join("app", "api", "revalidate", "route.ts"))
      assert.equal(/authorization/i.test(src), false, `${f} reads Authorization`);
    assert.equal(/console\.(log|info|warn|error|debug)/.test(src), false, `${f} logs`);
  }
});

test("the API lookup forwards the host and the visitor IP only", () => {
  const lib = code(read("lib", "site.ts"));
  const call = lib.slice(lib.indexOf("await fetch("), lib.indexOf("if (res.status === 404)"));
  assert.match(call, /headers: ip \? \{ "X-Forwarded-For": ip \} : undefined/);
  assert.equal(/credentials|cookie|authorization/i.test(call), false);
  // The cached answer is keyed by the host tag, never by anything the visitor sent.
  assert.match(call, /tags: \[siteTag\(host\)\]/);
});

test("slug hosts under academorix.com reach this Worker, not the console's wildcard", () => {
  const wrangler = code(read("wrangler.jsonc"));
  assert.match(
    wrangler,
    /\{\s*"pattern":\s*"\*\.sites\.academorix\.com\/\*",\s*"zone_name":\s*"academorix\.com"\s*\}/,
  );
  assert.match(
    wrangler,
    /\{\s*"pattern":\s*"\*\.sites-staging\.academorix\.com\/\*",\s*"zone_name":\s*"academorix\.com"\s*\}/,
  );
  const staging = wrangler.slice(wrangler.indexOf('"staging"'));
  assert.equal(
    /"\*\.sites\.academorix\.com\/\*"/.test(staging),
    false,
    "staging has no production route",
  );
});
