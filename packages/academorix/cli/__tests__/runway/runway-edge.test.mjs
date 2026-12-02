#!/usr/bin/env node
/*
 * ACA-3024: the rules of `runway gen edge` (ADR 0084 section 9.2) on small made-up trees: two units claiming one
 * host fail, a wildcard over another unit's host needs an `except`, a stale `except` fails, and the generator
 * writes and checks `.generated/edge/`. The real tree is in __tests__/deploy/edge-generated-parity.test.mjs.
 */
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";

import {
  loadUnits,
  validate,
  loadSchema,
} from "../../src/core/runway/functions/runway-lib.function.mjs";
import {
  buildEdge,
  edgeFindings,
  handHostLists,
  stableJson,
} from "../../src/core/runway/src/functions/edge.function.mjs";
import { runGenEdge } from "../../src/core/scripts/gen/edge.script.mjs";

const env = (target, extra = {}) => ({ trigger: "a push", target, approval: "none", ...extra });
const unit = (name, edge, targets = {}) => ({
  file: `apps/${name}/runway.yaml`,
  dir: `apps/${name}`,
  doc: {
    version: 2,
    unit: name,
    kind: "cloudflare-worker",
    owner: { lane: "x" },
    paths: { own: [`apps/${name}`] },
    ci: { stages: ["test"] },
    environments: {
      staging: env(targets.staging ?? `${name}-staging`),
      production: env(targets.production ?? name),
    },
    edge,
  },
});
const route = (host, extra = {}) => ({
  pattern: `${host}/*`,
  fallback: "custom_domain",
  state: "declared",
  ...extra,
});
const base = () => [
  unit("edge", {
    zone: "academorix.com",
    platformSuffixes: ["academorix.com", "workers.dev"],
    staging: { excluded: ["assets.academorix.com"] },
    production: { excluded: ["assets.academorix.com"] },
  }),
  unit("web", {
    app: "web",
    production: { hosts: { exact: ["academorix.com"] }, routes: [route("academorix.com")] },
  }),
  unit("console", {
    app: "console",
    maintenance: "switch",
    production: {
      hosts: { exact: ["console.academorix.com"], slug: true, customDomains: true },
      routes: [
        route("console.academorix.com", { state: "owned" }),
        route("*.academorix.com", { fallback: "console", probe: "edge-check.academorix.com" }),
        route("*", { fallback: "console", probe: "console.academorix.com" }),
      ],
      except: ["edge:assets.academorix.com", "web:academorix.com"],
    },
  }),
];
const messages = (units) => edgeFindings(units).map((f) => `${f.id} ${f.file}: ${f.message}`);

test("a tree whose declarations are right has no finding and generates the five files per environment and a manifest", () => {
  const { files, findings } = buildEdge(base());
  assert.deepEqual(findings, []);
  assert.deepEqual(Object.keys(files).sort(), [
    "attach-plan.production.json",
    "attach-plan.staging.json",
    "bindings.production.json",
    "bindings.staging.json",
    "manifest.json",
    "table.production.json",
    "table.staging.json",
    "wrangler.declared.production.json",
    "wrangler.declared.staging.json",
  ]);
  const table = JSON.parse(files["table.production.json"]);
  assert.equal(table.table.exact["console.academorix.com"], "console");
  assert.equal(table.table.slugApp, "console");
  assert.deepEqual(JSON.parse(files["attach-plan.production.json"]).owned, [
    "console.academorix.com/*",
  ]);
  assert.deepEqual(JSON.parse(files["bindings.production.json"]).bindings, [
    { app: "console", binding: "CONSOLE", worker: "console" },
    { app: "web", binding: "WEB", worker: "web" },
  ]);
});

test("two units claiming one host fail, and so do two claims of the academy-host catch-all", () => {
  const units = base();
  units[1].doc.edge.production.hosts.exact.push("console.academorix.com");
  units[1].doc.edge.production.hosts.slug = true;
  const out = messages(units).join("\n");
  assert.match(out, /`console\.academorix\.com` is claimed by console and web/);
  assert.match(out, /the academy-host catch-all \(hosts\.slug\) is claimed by console and web/);
});

test("two units claiming one route pattern fail", () => {
  const units = base();
  units[1].doc.edge.production.routes.push(route("console.academorix.com"));
  assert.match(
    messages(units).join("\n"),
    /`console\.academorix\.com` is claimed by console and web/,
  );
});

test("a wildcard over another unit's host needs the owner of the broader pattern to say so", () => {
  const units = base();
  units[2].doc.edge.production.except = ["edge:assets.academorix.com"];
  const out = messages(units);
  assert.equal(out.length, 1);
  assert.match(out[0], /console's `\*` also covers web's `academorix\.com`/);
  assert.match(out[0], /add "web:academorix\.com" to edge\.production\.except/);
});

test("a new host of another unit in the zone fails until the catch-all's owner lists it", () => {
  const units = base();
  units[1].doc.edge.production.hosts.exact.push("shop.academorix.com");
  const out = messages(units).join("\n");
  assert.match(out, /covers web's `shop\.academorix\.com`/);
});

test("an except entry nothing covers any more is stale and fails", () => {
  const units = base();
  units[2].doc.edge.production.except.push("web:www.academorix.com");
  assert.match(messages(units).join("\n"), /except names "web:www\.academorix\.com"/);
});

test("a wildcard family covers a narrower host of another unit only on its own labels", () => {
  const units = base();
  units.push(
    unit("sites", {
      app: "sites",
      maintenance: "own_page",
      production: {
        hosts: { families: [{ suffix: "sites.academorix.com" }] },
        routes: [
          route("*.sites.academorix.com", {
            fallback: "sites",
            probe: "edge-check.sites.academorix.com",
          }),
        ],
      },
    }),
  );
  // The console's `*.academorix.com/*` route covers the sites pattern: declared on purpose, or it fails.
  assert.match(messages(units).join("\n"), /covers sites's `\*\.sites\.academorix\.com`/);
  units[2].doc.edge.production.except.push("sites:*.sites.academorix.com");
  assert.deepEqual(messages(units), []);
  const overlap = JSON.parse(buildEdge(units).files["manifest.json"]).overlaps.production.find(
    (o) => o.answers === "sites",
  );
  assert.equal(overlap.host, "*.sites.academorix.com");
  assert.equal(overlap.broader, "*.academorix.com");
});

test("a fallback Worker no unit targets, an owned route of a missing Worker and a cache on a private path fail", () => {
  const units = base();
  units[1].doc.edge.production.routes[0].fallback = "academorix-ghost";
  assert.match(messages(units).join("\n"), /falls back to the Worker "academorix-ghost"/);

  const pending = base();
  pending.push(
    unit("oversight", {
      app: "oversight",
      staging: {
        hosts: { exact: ["oversight-staging.academorix.com"] },
        routes: [route("oversight-staging.academorix.com", { state: "owned" })],
      },
    }),
  );
  delete pending[3].doc.environments.staging; // no staging Worker: pending
  assert.match(messages(pending).join("\n"), /oversight has no running staging environment/);
  const t = JSON.parse(
    buildEdge(
      pending.map((u) =>
        u.doc.unit === "oversight"
          ? {
              ...u,
              doc: {
                ...u.doc,
                edge: {
                  ...u.doc.edge,
                  staging: {
                    ...u.doc.edge.staging,
                    routes: [route("oversight-staging.academorix.com")],
                  },
                },
              },
            }
          : u,
      ),
    ).files["table.staging.json"],
  );
  assert.deepEqual(t.pendingWorkers, ["oversight"]);

  const cached = base();
  cached[1].doc.edge.production.cache = [{ path: "/api/me", mode: "ttl", ttl: 60 }];
  assert.match(messages(cached).join("\n"), /never cache an authenticated path/);
});

test("hosts without an app are refused", () => {
  const units = base();
  delete units[1].doc.edge.app;
  assert.match(messages(units).join("\n"), /declares hosts but edge\.app is missing/);
});

test("the schema accepts the real shape and refuses an unknown field", () => {
  const schema = loadSchema(".", "unit-v2");
  const ok = base()[2].doc;
  assert.deepEqual(validate(ok, schema), []);
  const bad = structuredClone(ok);
  bad.edge.production.hosts.wildcard = true;
  bad.edge.production.routes[0].state = "attached";
  const out = validate(bad, schema).join("\n");
  assert.match(out, /edge\.production\.hosts\.wildcard: unknown property/);
  assert.match(out, /edge\.production\.routes\[0\]\.state: must be one of/);
});

test("gen writes .generated/edge and --check fails on drift, then passes again after a regeneration", () => {
  const dir = mkdtempSync(join(tmpdir(), "edge-tree-"));
  const yaml = (u) => {
    const lines = JSON.stringify(u.doc, null, 2);
    mkdirSync(join(dir, dirname(u.file)), { recursive: true });
    writeFileSync(join(dir, u.file), lines); // JSON is YAML
  };
  base().forEach(yaml);
  assert.equal(loadUnits(dir).length, 3);
  assert.equal(runGenEdge({ root: dir, check: true }).ok, false, "nothing generated yet");
  const written = runGenEdge({ root: dir });
  assert.equal(written.ok, true, written.lines.join("\n"));
  assert.equal(runGenEdge({ root: dir, check: true }).ok, true);
  // A hand edit of the table fails the check; so does a runway.yaml changed without regenerating.
  const table = join(dir, ".generated/edge/table.production.json");
  writeFileSync(table, readFileSync(table, "utf8").replace('"console"', '"web"'));
  assert.equal(runGenEdge({ root: dir, check: true }).ok, false);
  runGenEdge({ root: dir });
  assert.equal(runGenEdge({ root: dir, check: true }).ok, true);
  const web = base()[1];
  web.doc.edge.production.routes[0].state = "owned";
  yaml(web);
  const stale = runGenEdge({ root: dir, check: true });
  assert.equal(stale.ok, false);
  assert.match(stale.lines.join("\n"), /attach-plan\.production\.json/);
  // A finding stops the write.
  web.doc.edge.production.hosts.exact.push("console.academorix.com");
  yaml(web);
  const refused = runGenEdge({ root: dir });
  assert.equal(refused.ok, false);
  assert.match(refused.lines.join("\n"), /nothing written/);
});

test("stableJson sorts keys and ends with a newline", () => {
  assert.equal(
    stableJson({ b: 1, a: { d: [2, { z: 1, y: 2 }], c: 0 } }),
    '{\n  "a": {\n    "c": 0,\n    "d": [\n      2,\n      {\n        "y": 2,\n        "z": 1\n      }\n    ]\n  },\n  "b": 1\n}\n',
  );
});

test("E3 counts the hand lists that are still there", () => {
  const dir = mkdtempSync(join(tmpdir(), "edge-hand-"));
  mkdirSync(join(dir, "w"), { recursive: true });
  writeFileSync(
    join(dir, "w/table.ts"),
    '// "a.academorix.com" in a comment is not counted\nexport const OWNED = { staging: ["x.academorix.com/*"] };\nconst SWITCHED_APPS = new Set();\n',
  );
  assert.deepEqual(handHostLists(dir, ["w/table.ts", "w/missing.ts"]), [
    { file: "w/table.ts", literals: 1, constants: ["OWNED", "SWITCHED_APPS"] },
  ]);
});
