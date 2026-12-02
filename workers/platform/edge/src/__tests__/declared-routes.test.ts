// ACA-2088 step 1: wrangler.jsonc is the one place the edge's routes are declared. This file keeps
// the declaration, src/owned.ts (what is attached) and ROUTES in src/table.ts (what the edge can own,
// with its fallbacks) from drifting apart, pins the production bindings, and checks that the declared
// blocks are never deployed. Pure: reads files (node --test).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { parseJsonc } from "./jsonc.ts";
import { OWNED } from "../functions/owned.function.ts";
import {
  EDGE_ENVS,
  EDGE_WORKER,
  EXCLUDED_HOSTS,
  type EdgeEnv,
  patternHost,
  PENDING_WORKERS,
  resolveHost,
  ROUTES,
  TABLES,
  ZONE,
} from "../functions/table.function.ts";

const edgeDir = join(import.meta.dirname, "../..");
const repoRoot = join(edgeDir, "..", "..", "..");
const wrangler = parseJsonc(readFileSync(join(edgeDir, "wrangler.jsonc"), "utf8"));

interface Declared {
  pattern: string;
  zone_name: string;
}
const DECLARED_BLOCK: Record<EdgeEnv, string> = {
  production: "declared-production",
  staging: "declared-staging",
};
const declared = (e: EdgeEnv): Declared[] => wrangler.env[DECLARED_BLOCK[e]].routes;

/** What the edge can own: ROUTES without the retired and the excluded. */
const ownable = (e: EdgeEnv) => ROUTES[e].filter((r) => !r.retired && !r.excluded);

/** Routes of a host whose app has no Worker yet (PENDING_WORKERS): declared and catalogued, never attached. */
const pendingPatterns = (e: EdgeEnv): string[] =>
  ownable(e)
    .filter((r) => {
      const hit = resolveHost(r.probe, TABLES[e]);
      return hit.kind === "app" && PENDING_WORKERS[e].includes(hit.app);
    })
    .map((r) => r.pattern);

for (const e of EDGE_ENVS) {
  test(`${e}: the declared routes are exactly the routes the edge can own, each on its zone`, () => {
    const block = wrangler.env[DECLARED_BLOCK[e]];
    assert.equal(block.name, EDGE_WORKER[e]);
    const got = declared(e);
    assert.equal(new Set(got.map((r) => r.pattern)).size, got.length, "no duplicate");
    assert.deepEqual(new Set(got.map((r) => r.pattern)), new Set(ownable(e).map((r) => r.pattern)));
    for (const r of ownable(e)) {
      const d = got.find((x) => x.pattern === r.pattern);
      assert.equal(d?.zone_name, r.zone ?? ZONE, `${r.pattern}: zone`);
    }
  });

  test(`${e}: what is attached (owned.ts) is declared, on the zone cf-edge-routes manages, and never excluded or retired`, () => {
    const decl = new Set(declared(e).map((r) => r.pattern));
    for (const p of OWNED[e]) {
      assert.ok(decl.has(p), `${p} is owned but not declared in wrangler.jsonc`);
      const route = ROUTES[e].find((r) => r.pattern === p);
      assert.ok(route, p);
      assert.equal(route.retired, undefined, `${p} is retired`);
      assert.equal(route.excluded, undefined, `${p} stays out of the edge`);
      assert.equal(route.zone ?? ZONE, ZONE, `${p} is on another zone`);
    }
  });

  test(`${e}: the deployed block carries no routes of its own (they are attached after the deploy)`, () => {
    const deployed = e === "production" ? wrangler : wrangler.env.staging;
    assert.deepEqual(deployed.routes, []);
  });
}

test("staging attaches every declared route whose Worker exists: all other staging hosts go through the staging edge", () => {
  const pending = new Set(pendingPatterns("staging"));
  assert.deepEqual(
    new Set(OWNED.staging),
    new Set(
      declared("staging")
        .map((r) => r.pattern)
        .filter((p) => !pending.has(p)),
    ),
  );
});

test("a host whose Worker is missing stays declared and catalogued, and is not attached (ACA-2088 staging deploy fix)", () => {
  assert.deepEqual(pendingPatterns("staging"), ["oversight-staging.academorix.com/*"]);
  assert.deepEqual(pendingPatterns("production"), []);
  for (const p of pendingPatterns("staging")) {
    assert.ok(
      declared("staging").some((r) => r.pattern === p),
      `${p} is declared`,
    );
    assert.ok(
      ROUTES.staging.some((r) => r.pattern === p),
      `${p} is catalogued`,
    );
    assert.equal(OWNED.staging.includes(p), false, `${p} is not attached`);
    // Handed back to no Worker, never to a Worker that is not in the account.
    assert.equal(ROUTES.staging.find((r) => r.pattern === p)?.fallback, null);
  }
});

test("production declares the whole host set but attaches only part of it (steps 3 and 4; ACA-2928 console + ops)", () => {
  const decl = new Set(declared("production").map((r) => r.pattern));
  for (const p of [
    "academorix.com/*",
    "www.academorix.com/*",
    "apps.academorix.com/*",
    "help.academorix.com/*",
    "docs.academorix.com/*",
    "ops.academorix.com/*",
    "pitch.academorix.com/*",
    "*.academorix.com/*",
    "*.sites.academorix.com/*",
    "*.academorix.site/*",
    "*/*",
  ])
    assert.ok(decl.has(p), `${p} is declared`);
  assert.deepEqual(wrangler.routes, [], "the top level (production) attaches nothing");
  // The attach list is a subset of the declaration, never the other way round.
  assert.ok(OWNED.production.length < decl.size, "declared, not attached");
  // The site hosts on their own zone and the custom-hostname fallback are declared on the right zones.
  const site = declared("production").find((r) => r.pattern === "*.academorix.site/*");
  assert.equal(site?.zone_name, "academorix.site");
  const fallback = declared("production").find((r) => r.pattern === "*/*");
  assert.equal(fallback?.zone_name, ZONE);
  assert.equal(ROUTES.production.find((r) => r.pattern === "*/*")?.fallback, "academorix-console");
});

test("production binds exactly the six Workers, with no Oversight; staging binds five, with no Oversight and no Pitch", () => {
  const prod = Object.fromEntries(
    wrangler.services.map((s: { binding: string; service: string }) => [s.binding, s.service]),
  );
  assert.deepEqual(prod, {
    CONSOLE: "academorix-console",
    WEB: "academorix-web",
    DOCS: "academorix-docs",
    OPS: "academorix-operator",
    SITES: "academorix-sites",
    PITCH: "academorix-pitch",
  });
  assert.equal(JSON.stringify(wrangler).includes("academorix-oversight-demo"), false);
  const staging = Object.fromEntries(
    wrangler.env.staging.services.map((s: { binding: string; service: string }) => [
      s.binding,
      s.service,
    ]),
  );
  assert.deepEqual(staging, {
    CONSOLE: "academorix-console-staging",
    DOCS: "academorix-docs-staging",
    OPS: "academorix-operator-staging",
    WEB: "academorix-web-staging",
    SITES: "academorix-sites-staging",
  });
  // A service binding to a Worker that is not in the account fails the whole deploy: the staging edge
  // binds no Oversight (its Worker is missing) and no Pitch (one Worker, no staging host).
  assert.equal(JSON.stringify(wrangler.env.staging).includes("oversight"), false);
  assert.equal(JSON.stringify(wrangler.env.staging.services).includes("pitch"), false);
  assert.deepEqual(PENDING_WORKERS.staging, ["oversight"]);
  // The Worker it will bind once it exists is the one apps/oversight names (an existing name, none invented).
  const oversight = parseJsonc(
    readFileSync(
      join(edgeDir, "..", "..", "..", "apps", "oversight", "oversight", "wrangler.jsonc"),
      "utf8",
    ),
  );
  assert.equal(oversight.env.staging.name, "academorix-oversight-staging");
});

test("the hosts that stay out of the edge are named in the config and declare no route", () => {
  const want = EXCLUDED_HOSTS.join(" ");
  for (const e of EDGE_ENVS)
    assert.equal(wrangler.env[DECLARED_BLOCK[e]].vars.EDGE_EXCLUDED_HOSTS, want, e);
  for (const e of EDGE_ENVS)
    for (const r of declared(e))
      assert.equal(
        EXCLUDED_HOSTS.includes(patternHost(r.pattern)),
        false,
        `${e}: ${r.pattern} is declared but stays out of the edge`,
      );
});

test("the declared blocks are never deployed: CI and the package scripts only name the deployed ones", () => {
  const workflow = readFileSync(join(repoRoot, ".github", "workflows", "frontends.yml"), "utf8");
  assert.equal(workflow.includes("declared-"), false);
  const pkg = readFileSync(join(edgeDir, "package.json"), "utf8");
  assert.equal(pkg.includes("declared-"), false);
  for (const block of Object.values(DECLARED_BLOCK))
    assert.equal(wrangler.env[block].observability.enabled, false, `${block}: logging off`);
});
