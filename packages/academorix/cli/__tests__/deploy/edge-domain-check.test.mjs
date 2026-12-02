#!/usr/bin/env node
/* ACA-2177: one host, one owner: a host the edge owns is not also a Custom Domain or a second route of another Worker. */
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { DETACH_PENDING } from "../../../../../workers/platform/edge/src/functions/detach.function.ts";
import { OWNED } from "../../../../../workers/platform/edge/src/functions/owned.function.ts";
import { EDGE_WORKER } from "../../../../../workers/platform/edge/src/functions/table.function.ts";
import {
  allPages,
  appFolders,
  checkLive,
  checkStatic,
  declarationsOf,
  findAmbiguities,
  hostOf,
  judgeAmbiguities,
  parseJsonc,
  readZone,
  staticDeclarations,
} from "../../src/core/scripts/deploy/edge-domain-check.script.mjs";

const edge = "academorix-edge-staging";
const owned = ["staging.ops.academorix.com/*", "*.sites-staging.academorix.com/*"];

test("a wrangler.jsonc parses: comments, comment markers inside strings, trailing commas", () => {
  const value = parseJsonc(`{
    // a line comment
    "url": "https://example.com/a//b", /* a block
      comment */
    "routes": [{ "pattern": "x.example.com", "custom_domain": true, },],
    "note": "a \\" quote // not a comment",
  }`);
  assert.equal(value.url, "https://example.com/a//b");
  assert.deepEqual(value.routes, [{ pattern: "x.example.com", custom_domain: true }]);
  assert.equal(value.note, 'a " quote // not a comment');
  assert.throws(() => parseJsonc("{ nope"));
});

test("a block's Custom Domains and routes are told apart", () => {
  assert.deepEqual(
    declarationsOf({
      name: "academorix-web-staging",
      routes: [
        { pattern: "Staging.Academorix.com", custom_domain: true },
        { pattern: "academorix.online/*", zone_name: "academorix.online" },
        "legacy.example.com/*",
      ],
    }),
    {
      customDomains: [{ hostname: "staging.academorix.com", service: "academorix-web-staging" }],
      routes: [
        { pattern: "academorix.online/*", script: "academorix-web-staging" },
        { pattern: "legacy.example.com/*", script: "academorix-web-staging" },
      ],
    },
  );
  assert.deepEqual(declarationsOf(undefined), { customDomains: [], routes: [] });
  assert.equal(hostOf("Staging.OPS.academorix.com/*"), "staging.ops.academorix.com");
});

test("a Custom Domain of another Worker on an owned host is ambiguous; the edge's own is not", () => {
  const found = findAmbiguities({
    owned,
    edge,
    routes: [],
    customDomains: [
      { hostname: "STAGING.ops.academorix.com", service: "academorix-operator-staging" },
      { hostname: "staging.ops.academorix.com", service: edge },
      { hostname: "staging.web.academorix.com", service: "academorix-web-staging" },
    ],
  });
  assert.equal(found.length, 1);
  assert.deepEqual(
    { host: found[0].host, kind: found[0].kind, worker: found[0].worker },
    {
      host: "staging.ops.academorix.com",
      kind: "custom-domain",
      worker: "academorix-operator-staging",
    },
  );
});

test("a second route on an owned host (even a no-Worker exclusion) is ambiguous; the catch-alls are not", () => {
  const found = findAmbiguities({
    owned,
    edge,
    customDomains: [],
    routes: [
      { pattern: "staging.ops.academorix.com/*", script: edge },
      { pattern: "staging.ops.academorix.com/api/*", script: "academorix-operator-staging" },
      { pattern: "staging.ops.academorix.com/health", script: null },
      { pattern: "staging.ops.academorix.com/edge/*", script: edge },
      { pattern: "*.academorix.com/*", script: "academorix-console-staging" },
      { pattern: "*/*", script: "academorix-console-staging" },
      { pattern: "other.academorix.com/*", script: "academorix-web-staging" },
    ],
  });
  assert.deepEqual(
    found.map((f) => [f.host, f.kind, f.worker]),
    [
      ["staging.ops.academorix.com", "route", "academorix-operator-staging"],
      ["staging.ops.academorix.com", "route", null],
    ],
  );
});

test("an owned route that points at another Worker, or at none, is ambiguous", () => {
  const found = findAmbiguities({
    owned,
    edge,
    customDomains: [],
    routes: [
      { pattern: "staging.ops.academorix.com/*" },
      { pattern: "*.sites-staging.academorix.com/*", script: "academorix-sites-staging" },
    ],
  });
  assert.deepEqual(
    found.map((f) => f.detail),
    [
      "the owned route staging.ops.academorix.com/* points at no Worker, not the edge",
      "the owned route *.sites-staging.academorix.com/* points at academorix-sites-staging, not the edge",
    ],
  );
});

test("an owned wildcard host clashes only with a route of the same pattern", () => {
  const found = findAmbiguities({
    owned: ["*.sites-staging.academorix.com/*"],
    edge,
    customDomains: [{ hostname: "x.sites-staging.academorix.com", service: "other" }],
    routes: [{ pattern: "x.sites-staging.academorix.com/*", script: "other" }],
  });
  assert.deepEqual(found, []);
});

test("the verdict: unlisted ambiguity fails, listed waits, stale and foreign list entries fail", () => {
  const found = [
    {
      host: "a.example.com",
      kind: "custom-domain",
      worker: "w",
      detail: "a.example.com is also a Custom Domain of w",
    },
    {
      host: "b.example.com",
      kind: "custom-domain",
      worker: "w",
      detail: "b.example.com is also a Custom Domain of w",
    },
  ];
  const own = ["a.example.com/*", "b.example.com/*"];
  const verdict = judgeAmbiguities({ found, pending: ["b.example.com"], stale: true, owned: own });
  assert.equal(verdict.errors.length, 1);
  assert.match(verdict.errors[0], /^a\.example\.com is also a Custom Domain of w; detach it/);
  assert.deepEqual(verdict.pending, ["b.example.com is also a Custom Domain of w"]);

  const stale = judgeAmbiguities({
    found: [],
    pending: ["a.example.com"],
    stale: true,
    owned: own,
  });
  assert.deepEqual(stale.errors, [
    "a.example.com is no longer ambiguous: take it out of workers/platform/edge/src/functions/detach.function.ts",
  ]);
  // The live check does not call a clean host stale (the repository's list is cleaned in its own change).
  assert.deepEqual(
    judgeAmbiguities({ found: [], pending: ["a.example.com"], stale: false, owned: own }).errors,
    [],
  );
  assert.match(
    judgeAmbiguities({ found: [], pending: ["z.example.com"], stale: false, owned: own }).errors[0],
    /z\.example\.com is in the detach list but the edge does not own it/,
  );
});

test("the repository today: staging has exactly the four hosts the CTO found, all pending; production has none", () => {
  const staging = checkStatic("staging");
  assert.deepEqual(staging.errors, []);
  assert.equal(staging.pending.length, 4);
  for (const host of [
    "staging.academorix.com",
    "staging.console.academorix.com",
    "staging.help.academorix.com",
    "staging.ops.academorix.com",
  ])
    assert.ok(
      staging.pending.some((p) => p.startsWith(`${host} is also a Custom Domain of academorix-`)),
      host,
    );
  // Production (ACA-2928, the maintenance move; owner 1 Dec): console., auth. and go. are owned;
  // console. and auth. are Custom Domains of the console and wait for their detach (the 24-hour
  // watch). go. has no Custom Domain, so it never waits. Nothing else may wait, and a listed host
  // must be an owned one.
  const production = checkStatic("production");
  assert.deepEqual(production.errors, []);
  assert.equal(production.pending.length, 2);
  for (const [host, worker] of [
    ["auth.academorix.com", "academorix-console"],
    ["console.academorix.com", "academorix-console"],
  ])
    assert.ok(
      production.pending.some((p) => p.startsWith(`${host} is also a Custom Domain of ${worker}`)),
      host,
    );
  assert.deepEqual([...DETACH_PENDING.production].sort(), [
    "auth.academorix.com",
    "console.academorix.com",
  ]);
  for (const env of ["staging", "production"]) {
    const ownedHosts = new Set(OWNED[env].map(hostOf));
    for (const host of DETACH_PENDING[env]) assert.ok(ownedHosts.has(host), `${env}: ${host}`);
  }
});

test("a production host moved to the edge while its app still declares the Custom Domain fails", () => {
  const { customDomains, routes } = staticDeclarations("production");
  const found = findAmbiguities({
    owned: ["help.academorix.com/*", "ops.academorix.com/*"],
    customDomains,
    routes,
    edge: EDGE_WORKER.production,
  });
  assert.deepEqual(
    found.map((f) => [f.host, f.worker]),
    [
      ["help.academorix.com", "academorix-docs"],
      ["ops.academorix.com", "academorix-operator"],
    ],
  );
  // Not on the detach list: both fail.
  const verdict = judgeAmbiguities({
    found,
    pending: [],
    stale: true,
    owned: ["help.academorix.com/*", "ops.academorix.com/*"],
  });
  assert.equal(verdict.errors.length, 2);
});

test("the static declarations of the real apps read every Worker's Custom Domains", () => {
  const { customDomains } = staticDeclarations("production");
  const hosts = new Set(customDomains.map((d) => d.hostname));
  for (const h of [
    "academorix.com",
    "app.academorix.com",
    "ops.academorix.com",
    "help.academorix.com",
  ])
    assert.ok(hosts.has(h), h);
  assert.ok(!customDomains.some((d) => d.service.startsWith("academorix-edge")));
});

test("live: the zone's Custom Domains and routes are read page by page and judged", async () => {
  const calls = [];
  const cf = async (path) => {
    calls.push(path);
    if (path.startsWith("/zones?name=academorix.com&account.id=acc1"))
      return { result: [{ id: "z1", account: { id: "acc1" } }] };
    if (path.startsWith("/accounts/acc1/workers/domains?zone_id=z1"))
      return {
        result: [
          {
            hostname: "staging.ops.academorix.com",
            service: "academorix-operator-staging",
            id: "x",
          },
        ],
        result_info: { total_pages: 1 },
      };
    if (path.startsWith("/zones/z1/workers/routes?page=1"))
      return {
        result: [{ id: "r1", pattern: "staging.ops.academorix.com/*", script: edge }],
        result_info: { total_pages: 2 },
      };
    if (path.startsWith("/zones/z1/workers/routes?page=2"))
      return {
        result: [{ id: "r2", pattern: "staging.help.academorix.com/x", script: "other" }],
        result_info: { total_pages: 2 },
      };
    throw new Error(`unexpected ${path}`);
  };
  const zone = await readZone(cf, "acc1");
  assert.equal(calls.filter((c) => c.includes("/workers/routes")).length, 2);
  assert.deepEqual(zone.customDomains, [
    { hostname: "staging.ops.academorix.com", service: "academorix-operator-staging" },
  ]);
  const verdict = checkLive("staging", zone);
  // staging.ops is pending (its Custom Domain); staging.help has an unlisted-path route of another Worker, but it is pending too.
  assert.deepEqual(verdict.errors, []);
  assert.equal(verdict.pending.length, 2);
  const clean = checkLive("staging", { customDomains: [], routes: [] });
  assert.deepEqual(clean, { errors: [], pending: [] });
  const bad = checkLive("staging", {
    customDomains: [],
    // ACA-2171: the owned staging sites pattern is the single-level one.
    routes: [{ pattern: "*-sites-staging.academorix.com/*", script: "academorix-sites-staging" }],
  });
  assert.equal(bad.errors.length, 1);
});

test("live: a zone from another account, and an empty page list, are handled", async () => {
  await assert.rejects(
    readZone(async () => ({ result: [{ id: "z", account: { id: "someone-else" } }] }), "acc1"),
    /not found in this account/,
  );
  assert.deepEqual(await allPages(async () => ({ result: [] }), "/x"), []);
});

test("the apps are read in their product folders (apps/<product>/<app>) and flat (apps/<app>); workers/ is not read", () => {
  const root = mkdtempSync(join(tmpdir(), "edge-domain-apps-"));
  try {
    const app = (dir, name, domain) => {
      mkdirSync(join(root, dir), { recursive: true });
      writeFileSync(
        join(root, dir, "wrangler.jsonc"),
        `{ // ${dir}\n "name": "${name}",\n "routes": [{ "pattern": "${domain}", "custom_domain": true }],\n}\n`,
      );
    };
    app("apps/academorix/console", "academorix-console", "app.example.com");
    app("apps/sites/sites", "academorix-sites", "sites.example.com");
    app("apps/flat", "academorix-flat", "flat.example.com");
    app("workers/platform/edge", "academorix-edge", "edge.example.com"); // a Worker, not an app
    mkdirSync(join(root, "apps/academorix/notes"), { recursive: true }); // no wrangler.jsonc: no app
    assert.deepEqual(appFolders(root), [
      "apps/academorix/console",
      "apps/flat",
      "apps/sites/sites",
    ]);
    const { customDomains } = staticDeclarations("production", root);
    assert.deepEqual(customDomains.map((d) => d.hostname).sort(), [
      "app.example.com",
      "flat.example.com",
      "sites.example.com",
    ]);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
