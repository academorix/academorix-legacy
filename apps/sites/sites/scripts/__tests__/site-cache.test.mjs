/**
 * The page cache (SITE-T37, CTO 26 Nov): on in every environment, emptied for an academy the
 * moment it publishes, and never holding anything private.
 *
 *   on        every wrangler.jsonc environment (prod, staging, staging-aws) binds the KV page cache
 *             and the D1 tag cache, live (not commented out); the build keeps them unless
 *             SITES_PAGE_CACHE=off; the frontends workflow deploys the sites with SITES_PAGE_CACHE=kv,
 *             so cache-bindings.mjs fills each environment's ids in before the upload.
 *   purge     the one cached thing, a host's `sites/resolve` answer, carries the tag `site:<host>`;
 *             POST /api/revalidate (marketing's publish, services/academorix/marketing/src/modules/site/services/site-purge.service.ts)
 *             expires exactly those tags at once, behind the shared token.
 *   private   never cached: the editor's preview (its API read, its page), the live data, the
 *             purge route's own answers and the 404 view. Nothing else in the app reaches Next's
 *             data cache, and no page is made static.
 */
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { asNotFound } from "../../src/functions/edge-request.function.ts";
import { withPreviewHeaders } from "../../src/functions/preview.function.ts";
import { missingIn, splitConfig, WORKERS, withIds } from "../cache-bindings.mjs";

const SITES = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
const ROOT = resolve(SITES, "..", "..");
const read = (...p) => readFileSync(join(SITES, ...p), "utf8");
/** Source without its comments, so a commented-out line never counts. */
const code = (src) => src.replace(/\/\*[\s\S]*?\*\/|(^|[^:"])\/\/.*$/gm, "$1");

const KV = /\{\s*"binding":\s*"NEXT_INC_CACHE_KV"/;
const D1 = /\{\s*"binding":\s*"NEXT_TAG_CACHE_D1"\s*,\s*"database_name":\s*"([^"]+)"/;

/** Every source file of the app that runs on a request (app/, lib/, components/). */
function sources() {
  const out = [];
  const walk = (dir) => {
    for (const name of readdirSync(dir)) {
      const path = join(dir, name);
      if (statSync(path).isDirectory()) walk(path);
      else if (/\.(ts|tsx|mjs|js)$/.test(name)) out.push(path);
    }
  };
  for (const dir of ["app", "lib", "components"]) walk(join(SITES, dir));
  return out;
}

test("on: every environment binds the KV page cache and the D1 tag cache, uncommented", () => {
  const blocks = splitConfig(code(read("sites/wrangler.jsonc")));
  assert.deepEqual(Object.keys(blocks).sort(), Object.keys(WORKERS).sort());
  const names = new Set();
  for (const [env, block] of Object.entries(blocks)) {
    assert.match(block, KV, `${env}: no live NEXT_INC_CACHE_KV binding`);
    const d1 = D1.exec(block);
    assert.ok(d1, `${env}: no live NEXT_TAG_CACHE_D1 binding`);
    // One tag database per environment: a staging publish must never expire production pages.
    assert.ok(!names.has(d1[1]), `${env}: shares the tag database ${d1[1]}`);
    names.add(d1[1]);
    // The deploy creates and fills the ids (cache-bindings.mjs); none is pinned by hand.
    assert.deepEqual(missingIn(block), { kv: true, d1Name: d1[1] }, env);
  }
});

test("on: cache-bindings fills one environment's ids and leaves the other two as they were", () => {
  const text = read("sites/wrangler.jsonc");
  const blocks = splitConfig(text);
  assert.equal(
    Object.keys(WORKERS)
      .map((k) => blocks[k])
      .join(""),
    text,
  );
  for (const env of Object.keys(WORKERS)) {
    const patched = withIds(blocks[env], { kvId: "a".repeat(32), d1Id: "d1-id" });
    assert.deepEqual(missingIn(code(patched)), { kv: false, d1Name: null }, env);
    const again = splitConfig(
      Object.keys(WORKERS)
        .map((k) => (k === env ? patched : blocks[k]))
        .join(""),
    );
    for (const other of Object.keys(WORKERS).filter((k) => k !== env))
      assert.equal(again[other], blocks[other], `${env} changed ${other}`);
  }
});

test("on: the build keeps the cache unless SITES_PAGE_CACHE=off, and CI deploys with it", () => {
  const config = code(read("sites/open-next.config.ts"));
  assert.match(config, /process\.env\.SITES_PAGE_CACHE\s*!==\s*"off"/);
  assert.match(config, /incrementalCache:\s*kvIncrementalCache/);
  assert.match(config, /tagCache:\s*d1NextTagCache/);
  const workflow = readFileSync(join(ROOT, ".github", "workflows", "frontends.yml"), "utf8");
  const step =
    /name: Build \+ deploy academy websites[\s\S]*?run: bash packages\/academorix\/cli\/src\/core\/scripts\/deploy\/deploy-frontends\.sh "\$SCRIPT_ENV" sites/.exec(
      workflow,
    )?.[0];
  assert.ok(step, "frontends.yml has no sites deploy step");
  assert.match(step, /^\s*SITES_PAGE_CACHE:\s*kv\s*$/m);
});

test("on: the deploy script fills the cache ids by the build's rule, unless SITES_PAGE_CACHE=off", () => {
  const script = readFileSync(
    join(
      ROOT,
      "packages",
      "academorix",
      "cli",
      "src",
      "core",
      "scripts",
      "deploy",
      "deploy-frontends.sh",
    ),
    "utf8",
  );
  const sites = /^deploy_sites\(\) \{[\s\S]*?^\}/m.exec(script)?.[0];
  assert.ok(sites, "deploy-frontends.sh has no deploy_sites");
  assert.match(
    sites,
    /if \[ "\$\{SITES_PAGE_CACHE:-\}" != "off" \]; then\s+echo "== sites: cache bindings"\s+vault node apps\/sites\/sites\/scripts\/cache-bindings\.mjs "\$env_name"\s+fi/,
  );
  assert.doesNotMatch(sites, /SITES_PAGE_CACHE:-\}" = "kv"/);
});

test("purge: the cached resolve answer is tagged by host, and a publish expires that tag at once", () => {
  const site = code(read("sites", "src", "functions", "site.function.ts"));
  // Every cached read in site.ts carries its host's tag; other tags may sit beside it.
  const tagLists = [...site.matchAll(/tags:\s*\[([^\]]*)\]/g)].map((m) => m[1]);
  assert.ok(tagLists.length > 0, "site.ts tags no cached read");
  for (const tags of tagLists) assert.match(tags, /(^|,)\s*siteTag\(host\)\s*(,|$)/);
  const helpers = code(read("sites", "src", "functions", "revalidate.function.ts"));
  assert.match(helpers, /export const siteTag = \(host: string\) => `site:\$\{host\}`/);
  assert.match(helpers, /timingSafeEqual/);
  const route = code(read("sites", "src", "app", "api", "revalidate", "route.ts"));
  assert.match(route, /revalidateTag\(siteTag\(host\),\s*\{\s*expire:\s*0\s*\}\)/);
  assert.match(route, /bearerMatches\(req\.headers\.get\("authorization"\), token\)/);
  // The API posts here on publish (marketing site-purge.ts, called from site.ts / site-v2.ts).
  const purge = readFileSync(
    join(
      ROOT,
      "services",
      "academorix",
      "marketing",
      "src",
      "modules",
      "site",
      "services",
      "site-purge.service.ts",
    ),
    "utf8",
  );
  assert.match(code(purge), /\/api\/revalidate`/);
});

test("private: the purge route answers POST only and never lets an answer be cached", () => {
  const route = code(read("sites", "src", "app", "api", "revalidate", "route.ts"));
  const handlers = [...route.matchAll(/export async function (\w+)/g)].map((m) => m[1]);
  assert.deepEqual(handlers, ["POST"]);
  assert.match(route, /const NO_STORE = \{ "Cache-Control": "no-store" \}/);
  // Every answer (the refusals and the success) carries NO_STORE.
  const answers = [...route.matchAll(/NextResponse\.json\(/g)].length;
  const noStore = [...route.matchAll(/NextResponse\.json\([^;]*headers: NO_STORE/g)].length;
  assert.equal(noStore, answers);
});

test("private: the editor's preview and the live data are read past every cache", () => {
  for (const file of ["preview-site.ts", "live.ts"]) {
    const src = code(read("lib", file));
    assert.doesNotMatch(src, /unstable_cache|"use cache"/, file);
    const fetches = src.match(/await fetch\(/g) ?? [];
    assert.ok(fetches.length > 0, `${file} reads nothing`);
    assert.equal((src.match(/cache: "no-store"/g) ?? []).length, fetches.length, file);
  }
});

test("private: only the resolve answer reaches Next's data cache; no page is static", () => {
  for (const path of sources()) {
    const src = code(readFileSync(path, "utf8"));
    const file = relative(SITES, path);
    if (file !== join("lib", "site.ts"))
      assert.doesNotMatch(src, /unstable_cache\(|"use cache"/, `${file} caches data`);
    assert.doesNotMatch(src, /force-static|export const revalidate\s*=/, `${file} is static`);
    // A fetch that may be stored must name no visitor or token: only the resolve lookup may.
    if (/next:\s*\{\s*(revalidate|tags)/.test(src))
      assert.fail(`${file} stores a fetch in the data cache`);
  }
  // The stored resolve answer is keyed by host alone, never by the visitor's address or proof.
  const site = code(read("sites", "src", "functions", "site.function.ts"));
  assert.match(site, /\["sites-resolve", origin, host\]/);
});

test("private: a preview page is answered no-store and noindex", async () => {
  const page = new Response("<html><body>draft</body></html>", {
    status: 200,
    headers: { "Content-Type": "text/html", "Cache-Control": "public, max-age=60" },
  });
  const res = await withPreviewHeaders(page, "staging");
  assert.equal(res.headers.get("Cache-Control"), "no-store");
  assert.equal(res.headers.get("X-Robots-Tag"), "noindex, nofollow");
});

test("private: the 404 view is answered no-store", () => {
  const original = new Response("not found", { status: 404 });
  const view = new Response("<html>missing</html>", {
    status: 200,
    headers: { "content-type": "text/html", "Cache-Control": "public, max-age=60" },
  });
  const res = asNotFound(original, view);
  assert.equal(res.status, 404);
  assert.equal(res.headers.get("Cache-Control"), "no-store");
});
