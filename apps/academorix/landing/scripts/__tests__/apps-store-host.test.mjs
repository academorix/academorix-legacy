/**
 * The Apps store's host (ACA-2603): apps.academorix.com and apps-staging.academorix.com are the
 * store's route group, everything else on them stays the Worker's own, the landing's host keeps
 * its pages, and the host is declared in every place that makes it real (the Worker's Custom
 * Domains, the edge table, the deploy, the manifests). The rewrites are matched with Next's own
 * path matcher, the way the server and OpenNext match them. No network, no browser.
 *
 * Run: `pnpm --filter @academorix/web test`.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

import "../../../../../packages/academorix/cli/src/core/scripts/structure/ts-resolve.script.mjs";

import {
  APPS_STORE_HOSTS,
  APPS_STORE_IN_PRODUCTION,
  STORE_SEGMENT,
  storeOpen,
  storeOrigin,
  storeRedirects,
  storeRewrites,
  storeUrl,
} from "../../src/functions/apps-store/hosts.function.mjs";

const WEB = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const ROOT = resolve(WEB, "..", "..", "..");
const require = createRequire(join(WEB, "package.json"));
const { getPathMatch } = require("next/dist/shared/lib/router/utils/path-match");

const config = (await import(pathToFileURL(join(WEB, "next.config.mjs")).href)).default;
const configSource = readFileSync(join(WEB, "next.config.mjs"), "utf8");
const PREFIXES = [
  ...configSource.match(/const PREFIXES = \[([\s\S]*?)\];/)[1].matchAll(/"([^"]+)"/g),
].map((m) => m[1]);
const { beforeFiles } = await config.rewrites();

/** The first rewrite of `rules` for this host and path, applied as Next applies it; null if none. */
function rewrite(rules, host, path) {
  for (const r of rules) {
    const hostIs = (h) => h.type === "host" && new RegExp(`^${h.value}$`).test(host);
    if (r.has && !r.has.every(hostIs)) continue;
    if (r.missing?.some(hostIs)) continue;
    const params = getPathMatch(r.source, { removeUnnamedParams: true, strict: true })(path);
    if (!params) continue;
    return r.destination.replace(/:([a-zA-Z]+)\*?/g, (_m, k) => {
      const v = params[k];
      return Array.isArray(v) ? v.join("/") : (v ?? "");
    });
  }
  return null;
}

const STORE_HOSTS = Object.values(APPS_STORE_HOSTS);

describe("the store's host and address segment", () => {
  it("names the production and staging hosts and the route group's segment once", () => {
    assert.deepEqual(APPS_STORE_HOSTS, {
      production: "apps.academorix.com",
      staging: "apps-staging.academorix.com",
    });
    assert.equal(STORE_SEGMENT, "store");
  });

  it("serves a route group under src/app/[locale]/(apps-store)/store", () => {
    const page = readFileSync(
      join(WEB, "src", "app", "[locale]", "(apps-store)", STORE_SEGMENT, "page.tsx"),
      "utf8",
    );
    assert.match(page, /storeOpen\(process\.env\.NEXT_PUBLIC_APP_ENV\)/);
    assert.match(page, /notFound\(\)/);
  });
});

describe("routing on the store host", () => {
  for (const host of STORE_HOSTS) {
    it(`${host}: every address is the store`, () => {
      assert.equal(rewrite(beforeFiles, host, "/"), "/en/store");
      assert.equal(rewrite(beforeFiles, host, "/ar"), "/ar/store");
      assert.equal(rewrite(beforeFiles, host, "/ru"), "/ru/store");
      assert.equal(rewrite(beforeFiles, host, "/zh-hans"), "/zh-hans/store");
      assert.equal(
        rewrite(beforeFiles, host, "/category/reach-families"),
        "/en/store/category/reach-families",
      );
      assert.equal(rewrite(beforeFiles, host, "/ar/app/wearables"), "/ar/store/app/wearables");
    });

    it(`${host}: the Worker's own paths and files stay its own`, () => {
      for (const path of ["/_next/static/chunk.js", "/favicon.ico", "/photos/img-001.webp"])
        assert.equal(rewrite(beforeFiles, host, path), null, path);
      // `/api/...` and `/.well-known/...` fall through to no store rewrite (and none of the landing's).
      for (const path of ["/api/forms/demo", "/.well-known/security.txt"]) {
        const to = rewrite(beforeFiles, host, path);
        assert.ok(to === null || !to.includes(`/${STORE_SEGMENT}`), `${path} -> ${to}`);
      }
    });

    it(`${host}: an address that already names the store is served as it is`, () => {
      assert.equal(rewrite(beforeFiles, host, "/ar/store"), null);
      assert.equal(rewrite(beforeFiles, host, "/ar/store/category/x"), null);
      // English `/store` goes through the landing's own English rewrite to `/en/store`.
      assert.equal(rewrite(beforeFiles, host, "/store"), "/en/store");
    });
  }

  it("the landing's host keeps its own pages", () => {
    for (const host of ["academorix.com", "staging.academorix.com", "localhost"]) {
      assert.equal(rewrite(beforeFiles, host, "/"), "/en", host);
      assert.equal(rewrite(beforeFiles, host, "/pricing"), "/en/pricing", host);
      assert.equal(rewrite(beforeFiles, host, "/ar/pricing"), null, host);
      // On the landing's host (dev, previews) the store answers at `/store`.
      assert.equal(rewrite(beforeFiles, host, "/store"), "/en/store", host);
    }
  });

  it("a host that only looks like the store's is not the store", () => {
    for (const host of [
      "appsXacademorix.com",
      "apps.academorix.com.evil.example",
      "xapps.academorix.com",
    ])
      assert.notEqual(rewrite(beforeFiles, host, "/"), "/en/store", host);
  });

  it("the store's rewrites come first in next.config.mjs", () => {
    const own = storeRewrites(PREFIXES);
    assert.deepEqual(beforeFiles.slice(0, own.length), own);
    assert.equal(own.length, 4 * STORE_HOSTS.length);
  });
});

describe("the store's origin, addresses and the production switch", () => {
  it("accepts only an https origin on a store host", () => {
    assert.equal(storeOrigin("https://apps.academorix.com"), "https://apps.academorix.com");
    assert.equal(storeOrigin("https://apps.academorix.com/"), "https://apps.academorix.com");
    assert.equal(
      storeOrigin(" https://apps-staging.academorix.com "),
      "https://apps-staging.academorix.com",
    );
    for (const raw of [
      undefined,
      "",
      "http://apps.academorix.com",
      "https://academorix.com",
      "https://apps.academorix.com/store",
      "https://apps.academorix.com:8443",
      "https://apps.academorix.com?x=1",
      "not a url",
    ])
      assert.equal(storeOrigin(raw), null, String(raw));
  });

  it("writes store addresses on the store host, or under /store without one", () => {
    const o = "https://apps.academorix.com";
    assert.equal(storeUrl("/", "", o), "https://apps.academorix.com/");
    assert.equal(storeUrl("/", "/ar", o), "https://apps.academorix.com/ar");
    assert.equal(storeUrl("/category/reach-families", "", o), `${o}/category/reach-families`);
    assert.equal(storeUrl("category/x", "/ru", o), `${o}/ru/category/x`);
    assert.equal(storeUrl("/", "", null), "/store");
    assert.equal(storeUrl("", "/ar", null), "/ar/store");
    assert.equal(storeUrl("/category/x", "/ar", null), "/ar/store/category/x");
  });

  it("stays OFF in production until the owner opens it; open everywhere else", () => {
    assert.equal(APPS_STORE_IN_PRODUCTION, false);
    assert.equal(storeOpen("production"), false);
    assert.equal(storeOpen("production", true), true);
    assert.equal(storeOpen("staging"), true);
    assert.equal(storeOpen(undefined), true);
  });

  it("redirects /store on the landing's host to the store host only when it has one and is open", () => {
    assert.deepEqual(storeRedirects(PREFIXES, null, true), []);
    assert.deepEqual(storeRedirects(PREFIXES, "https://apps.academorix.com", false), []);
    const rules = storeRedirects(PREFIXES, "https://apps.academorix.com", true);
    assert.equal(rules.length, 2 * (PREFIXES.length + 1));
    for (const r of rules) {
      assert.equal(r.permanent, false);
      assert.deepEqual(
        r.missing.map((m) => m.value),
        STORE_HOSTS.map((h) => h.replaceAll(".", "\\.")),
      );
    }
    assert.equal(rewrite(rules, "academorix.com", "/store"), "https://apps.academorix.com/");
    assert.equal(rewrite(rules, "academorix.com", "/ar/store"), "https://apps.academorix.com/ar");
    assert.equal(
      rewrite(rules, "academorix.com", "/store/category/x"),
      "https://apps.academorix.com/category/x",
    );
    assert.equal(rewrite(rules, "apps.academorix.com", "/store"), null);
  });

  it("next.config.mjs adds no store redirect to a build without a store origin", async () => {
    const redirects = await config.redirects();
    assert.ok(!redirects.some((r) => r.source === `/${STORE_SEGMENT}`));
  });
});

const { parseJsonc } =
  await import("../../../../../packages/academorix/cli/src/core/scripts/deploy/edge-domain-check.script.mjs");

describe("the host is declared where it becomes real", () => {
  const wrangler = parseJsonc(readFileSync(join(WEB, "wrangler.jsonc"), "utf8"));
  const domains = (block) =>
    (block.routes ?? []).filter((r) => r.custom_domain).map((r) => r.pattern);

  it("production: the host is a Custom Domain of the landing Worker (DNS record and certificate on deploy)", () => {
    assert.ok(domains(wrangler).includes(APPS_STORE_HOSTS.production));
    for (const [name, block] of Object.entries(wrangler.env))
      for (const host of STORE_HOSTS)
        assert.ok(!domains(block).includes(host), `${name} must not claim ${host}`);
    assert.ok(!domains(wrangler).includes(APPS_STORE_HOSTS.staging));
  });

  it("staging: the one-label host is a route the staging edge owns and hands to the staging landing", async () => {
    // One label under the zone: Universal SSL and the wildcard record cover it, no certificate of its own.
    assert.match(APPS_STORE_HOSTS.staging, /^[a-z-]+\.academorix\.com$/);
    const { OWNED } =
      await import("../../../../../workers/platform/edge/src/functions/owned.function.ts");
    assert.ok(OWNED.staging.includes(`${APPS_STORE_HOSTS.staging}/*`));
    const edge = parseJsonc(
      readFileSync(join(ROOT, "workers", "platform", "edge", "wrangler.jsonc"), "utf8"),
    );
    const web = edge.env.staging.services.find((s) => s.binding === "WEB");
    assert.equal(web?.service, wrangler.env.staging.name);
  });

  it("the edge table sends each host to the landing app, and hands production's back to its Custom Domain", async () => {
    const { ROUTES, TABLES, resolveHost } =
      await import("../../../../../workers/platform/edge/src/functions/table.function.ts");
    assert.equal(resolveHost(APPS_STORE_HOSTS.production, TABLES.production).app, "web");
    assert.equal(resolveHost(APPS_STORE_HOSTS.staging, TABLES.staging).app, "web");
    const route = ROUTES.production.find((r) => r.pattern === `${APPS_STORE_HOSTS.production}/*`);
    assert.equal(route?.fallback, null);
    // Closed in production (404) until the owner opens it: the probe asks only for no server error.
    assert.equal(route?.expect, "below-500");
  });

  it("the deploy builds staging and production with their store origin, and nothing else with one", () => {
    const sh = readFileSync(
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
    const block = (env) => sh.match(new RegExp(`\\n  ${env}\\)\\n([\\s\\S]*?);;`))[1];
    assert.match(block("staging"), /apps_store_url=https:\/\/apps-staging\.academorix\.com/);
    assert.match(block("prod"), /apps_store_url=https:\/\/apps\.academorix\.com/);
    for (const env of ["staging-aws", "dev", "preview"])
      assert.doesNotMatch(block(env), /apps_store_url=/, env);
    assert.match(sh, /NEXT_PUBLIC_APPS_STORE_URL="\$apps_store_url"/);
  });

  it("the app's manifests list the production host as its own, never the edge-served staging one", () => {
    const esc = (host) => host.replaceAll(".", "\\.");
    const runway = readFileSync(join(WEB, "runway.yaml"), "utf8");
    const lists = [...runway.matchAll(/^\s*hosts: \[([^\]]*)\]/gm)].map((m) => m[1]);
    assert.ok(lists.some((l) => l.includes(APPS_STORE_HOSTS.production)));
    assert.ok(lists.every((l) => !l.includes(APPS_STORE_HOSTS.staging)));
    // `figentra.yaml` is gone: its host lists are runway.yaml's `edge:` block, whose production hosts
    // name the store host as the unit's own (the staging store host is the staging edge's route, and
    // the `hosts:` lists of the environments above already refuse it).
    const edge = runway.slice(runway.indexOf("\nedge:"));
    const productionHosts =
      edge.match(/\n  production:\n    hosts:\n      exact: \[([^\]]*)\]/)?.[1] ?? "";
    assert.match(productionHosts, new RegExp(esc(APPS_STORE_HOSTS.production)));
  });
});
