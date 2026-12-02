#!/usr/bin/env node
/*
 * ACA-3024 (ADR 0084 section 9, wave E steps 1 and 2): the edge's tables and routes come from the units'
 * runway.yaml `edge:` blocks. Until an environment is switched the edge still reads its hand tables, so this file is
 * the PARITY test on every pull request: the generated files say exactly what the hand lists say, in both
 * environments, and the first-run gate holds (the generated attach plan changes nothing against today's attached set).
 */
import assert from "node:assert/strict";
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { OWNED } from "../../../../../workers/platform/edge/src/functions/owned.function.ts";
import {
  switchedHost,
  NEVER_SWITCHED,
} from "../../../../../workers/platform/edge/src/functions/maintenance.ts";
import {
  BINDINGS,
  EDGE_ENVS,
  EDGE_WORKER,
  EXCLUDED_HOSTS,
  PENDING_WORKERS,
  PLATFORM_SUFFIXES,
  resolveHost,
  ROUTES,
  TABLES,
  ZONE,
} from "../../../../../workers/platform/edge/src/functions/table.function.ts";
import { loadUnits } from "../../src/core/runway/functions/runway-lib.function.mjs";
import {
  buildEdge,
  GENERATED_DIR,
  staleFiles,
} from "../../src/core/runway/src/functions/edge.function.mjs";
import { parseJsonc } from "../../src/core/scripts/deploy/edge-domain-check.script.mjs";
import { planRoutes, routesOfZone } from "../../src/core/scripts/deploy/cf-edge-routes.script.mjs";
import { runGenEdge } from "../../src/core/scripts/gen/edge.script.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../../../../..");
const units = loadUnits(root);
const built = buildEdge(units);
const gen = (name) => JSON.parse(built.files[name]);
const edgeDir = join(root, "workers", "platform", "edge");
const wrangler = parseJsonc(readFileSync(join(edgeDir, "wrangler.jsonc"), "utf8"));
const matrix = JSON.parse(
  readFileSync(join(edgeDir, "src", "__tests__", "host-matrix.json"), "utf8"),
);

const sorted = (list) => [...list].sort();
const byKey = (list, key) =>
  [...list].sort((a, b) => (a[key] < b[key] ? -1 : a[key] > b[key] ? 1 : 0));
const asSet = (list) => sorted(new Set(list));

test("the runway check finds nothing wrong with the declarations", () => {
  assert.deepEqual(built.findings, []);
});

test("the committed .generated/edge is exactly what the registry generates", () => {
  assert.deepEqual(staleFiles(root, built.files), []);
  assert.equal(runGenEdge({ root, check: true }).ok, true);
});

test("generating twice gives the same bytes, whatever order the units are read in", () => {
  const again = buildEdge([...units].reverse());
  assert.deepEqual(again.files, built.files);
});

for (const env of EDGE_ENVS) {
  const table = () => gen(`table.${env}.json`);

  test(`${env}: the generated host table is the hand table`, () => {
    const g = table().table;
    const h = TABLES[env];
    assert.deepEqual(g.exact, h.exact);
    const family = (f) => `${f.join ?? "."}${f.suffix} -> ${f.app}`;
    assert.deepEqual(asSet(g.families.map(family)), asSet(h.families.map(family)));
    assert.deepEqual(g.redirects, h.redirects);
    assert.deepEqual(asSet(g.excluded), asSet(h.excluded));
    assert.deepEqual(asSet(g.excluded), asSet(EXCLUDED_HOSTS));
    assert.deepEqual(asSet(g.reserved), asSet(h.reserved));
    assert.equal(g.slugApp, h.slugApp);
    assert.equal(g.customDomains, h.customDomains);
  });

  test(`${env}: the generated routes are the hand ROUTES, field for field`, () => {
    const key = (r) => r.pattern;
    const hand = ROUTES[env].map((r) => ({
      pattern: r.pattern,
      fallback: r.fallback,
      probe: r.probe,
      expect: r.expect,
      ...(r.retired ? { retired: true } : {}),
      ...(r.excluded ? { excluded: true } : {}),
      ...(r.zone ? { zone: r.zone } : {}),
    }));
    assert.deepEqual(byKey(table().routes, "pattern"), byKey(hand, "pattern"));
    assert.equal(new Set(table().routes.map(key)).size, table().routes.length, "no pattern twice");
  });

  test(`${env}: the generated attach plan owns exactly what the edge owns today`, () => {
    const plan = gen(`attach-plan.${env}.json`);
    assert.equal(plan.edge, EDGE_WORKER[env]);
    assert.deepEqual(asSet(plan.owned), asSet(OWNED[env]));
    assert.deepEqual(byKey(plan.catalogue, "pattern"), byKey(table().routes, "pattern"));
  });

  test(`${env}: the same Workers, bindings, zone, suffixes and maintenance sets as the hand lists`, () => {
    const t = table();
    assert.equal(t.zone, ZONE);
    assert.equal(t.edgeWorker, EDGE_WORKER[env]);
    assert.deepEqual(t.platformSuffixes, [...PLATFORM_SUFFIXES]);
    assert.deepEqual(t.pendingWorkers, [...PENDING_WORKERS[env]]);
    const bindings = gen(`bindings.${env}.json`).bindings;
    const block = env === "production" ? wrangler : wrangler.env.staging;
    assert.deepEqual(
      byKey(
        bindings.map((b) => ({ binding: b.binding, service: b.worker })),
        "binding",
      ),
      byKey(block.services, "binding"),
    );
    for (const b of bindings) assert.equal(b.binding, BINDINGS[b.app], b.app);
    // Maintenance: the apps that switch to the outage page, and the hosts that never do.
    for (const app of Object.keys(BINDINGS))
      assert.equal(
        t.maintenance.switchedApps.includes(app),
        switchedHost("x.academorix.com", { kind: "app" }, app),
        `${app} switches the same way`,
      );
    assert.deepEqual(asSet(t.maintenance.neverSwitched), asSet(NEVER_SWITCHED));
  });

  test(`${env}: the generated declared block is the edge's declared-${env} block of wrangler.jsonc`, () => {
    const g = gen(`wrangler.declared.${env}.json`);
    const block = wrangler.env[`declared-${env}`];
    assert.equal(g.name, block.name);
    assert.deepEqual(
      asSet(g.vars.EDGE_EXCLUDED_HOSTS.split(" ")),
      asSet(block.vars.EDGE_EXCLUDED_HOSTS.split(" ")),
    );
    assert.deepEqual(byKey(g.routes, "pattern"), byKey(block.routes, "pattern"));
  });

  test(`${env}: the generated table resolves every host of the matrix and the edge cases as the hand table does`, () => {
    const hosts = new Set([
      ...matrix.hosts.map((h) => h.host),
      ...Object.keys(TABLES[env].exact),
      ...TABLES[env].reserved,
      ...TABLES[env].excluded,
      ...Object.keys(TABLES[env].redirects),
      // the slug, family, custom-domain, look-alike and unknown cases
      "acme.academorix.com",
      "edge-check.academorix.com",
      "a.b.academorix.com",
      "acme.sites.academorix.com",
      "acme.academorix.site",
      "acme-sites-staging.academorix.com",
      "acme.sites-staging.academorix.com",
      "edge-check-sites-staging.academorix.com",
      "app.academorix.com",
      "academorix.com",
      "www.academorix.com",
      "status.academorix.com",
      "academy.example.org",
      "academorix.com.evil.example",
      "xn--acadmorix-e5b.com",
      "localhost",
      "10.0.0.1",
      "STAGING.Academorix.com:443",
    ]);
    for (const h of hosts)
      assert.deepEqual(resolveHost(h, table().table), resolveHost(h, TABLES[env]), `${env}: ${h}`);
  });
}

test("the first-run gate: the generated attach plan diffs EMPTY against today's attached set", () => {
  for (const env of EDGE_ENVS) {
    const plan = gen(`attach-plan.${env}.json`);
    // Today's zone: the owned patterns point at the edge, every other pattern of the catalogue at its fallback.
    const zoneRoutes = routesOfZone(ROUTES[env]).map((r, i) => ({
      id: `r${i}`,
      pattern: r.pattern,
      ...(OWNED[env].includes(r.pattern)
        ? { script: EDGE_WORKER[env] }
        : r.fallback
          ? { script: r.fallback }
          : {}),
    }));
    const generated = planRoutes({
      zoneRoutes,
      catalogue: routesOfZone(plan.catalogue),
      owned: plan.owned,
      edge: plan.edge,
    });
    assert.deepEqual(generated.errors, []);
    assert.deepEqual(generated.changes, [], `${env}: nothing to attach, nothing to hand back`);
    // And from an empty zone, it plans what the hand lists plan.
    const hand = planRoutes({
      zoneRoutes: [],
      catalogue: routesOfZone(ROUTES[env]),
      owned: OWNED[env],
      edge: EDGE_WORKER[env],
    });
    const fromGenerated = planRoutes({
      zoneRoutes: [],
      catalogue: routesOfZone(plan.catalogue),
      owned: plan.owned,
      edge: plan.edge,
    });
    assert.deepEqual(byKey(fromGenerated.changes, "pattern"), byKey(hand.changes, "pattern"));
  }
});

test("toggling one host changes only that route in the attach plan", () => {
  const flip = (state) => {
    const copy = structuredClone(units);
    const web = copy.find((u) => u.doc?.unit === "web");
    const route = web.doc.edge.production.routes.find((r) => r.pattern === "www.academorix.com/*");
    route.state = state;
    return buildEdge(copy);
  };
  const on = flip("owned");
  assert.deepEqual(on.findings, []);
  const before = gen("attach-plan.production.json");
  const after = JSON.parse(on.files["attach-plan.production.json"]);
  assert.deepEqual(
    asSet(after.owned).filter((p) => !before.owned.includes(p)),
    ["www.academorix.com/*"],
  );
  assert.deepEqual(
    asSet(before.owned).filter((p) => !after.owned.includes(p)),
    [],
  );
  assert.deepEqual(after.catalogue, before.catalogue, "the catalogue does not change");
  // Against today's zone it is one route: www. moves to the edge.
  const zone = routesOfZone(before.catalogue).map((r, i) => ({
    id: `r${i}`,
    pattern: r.pattern,
    ...(before.owned.includes(r.pattern)
      ? { script: before.edge }
      : r.fallback
        ? { script: r.fallback }
        : {}),
  }));
  const plan = planRoutes({
    zoneRoutes: zone,
    catalogue: routesOfZone(after.catalogue),
    owned: after.owned,
    edge: after.edge,
  });
  assert.deepEqual(
    plan.changes.map((c) => c.pattern),
    ["www.academorix.com/*"],
  );
  // The other generated files do not change at all: the table does not depend on who is attached.
  for (const name of Object.keys(built.files))
    if (!name.startsWith("attach-plan.production") && name !== "manifest.json")
      assert.equal(on.files[name], built.files[name], name);
  // Taking it off again is the same route in the other direction.
  const off = flip("declared");
  assert.equal(
    off.files["attach-plan.production.json"],
    built.files["attach-plan.production.json"],
  );
});

test("a planted hand edit of a generated file fails --check, and writing it back fixes it", () => {
  const dir = mkdtempSync(join(tmpdir(), "edge-gen-"));
  cpSync(join(root, GENERATED_DIR), join(dir, GENERATED_DIR), { recursive: true });
  assert.deepEqual(staleFiles(dir, built.files), []);
  const file = join(dir, GENERATED_DIR, "table.production.json");
  writeFileSync(
    file,
    readFileSync(file, "utf8").replace('"console.academorix.com"', '"x.academorix.com"'),
  );
  assert.deepEqual(staleFiles(dir, built.files), [`${GENERATED_DIR}/table.production.json`]);
  writeFileSync(join(dir, GENERATED_DIR, "extra.json"), "{}\n");
  assert.ok(staleFiles(dir, built.files).some((s) => s.includes("extra.json")));
});

test("the manifest names the owner of every host and pattern, and its hash covers every other file", () => {
  const m = gen("manifest.json");
  assert.equal(m.version, 1);
  assert.match(m.hash, /^[0-9a-f]{64}$/);
  assert.equal(m.owners.production.hosts["console.academorix.com"], "console");
  assert.equal(m.owners.production.hosts["help.academorix.com"], "docs");
  assert.equal(m.owners.production.hosts["ops.academorix.com"], "operator");
  assert.equal(m.owners.staging.hosts["oversight-staging.academorix.com"], "oversight");
  assert.equal(m.owners.production.patterns["*.sites.academorix.com/*"], "sites");
  const changed = structuredClone(units);
  changed.find((u) => u.doc?.unit === "docs").doc.edge.staging.hosts.exact = [
    "staging.help.academorix.com",
    "staging.docs.academorix.com",
  ];
  assert.notEqual(
    gen("manifest.json").hash,
    JSON.parse(buildEdge(changed).files["manifest.json"]).hash,
  );
});

test("host-matrix.json carries a case for every overlap, in both environments, and they are the manifest's", () => {
  const overlaps = matrix.overlaps;
  const manifest = gen("manifest.json").overlaps;
  for (const env of EDGE_ENVS) {
    const want = manifest[env].map((o) => ({
      host: o.host,
      answers: o.answers,
      broader: o.broader,
    }));
    assert.deepEqual(byKey(overlaps[env], "host"), byKey(want, "host"), `${env} overlaps`);
  }
  // Every production overlap is a host the wildcard would also match: the narrower unit answers it, by precedence.
  assert.ok(
    overlaps.production.some((o) => o.host === "help.academorix.com" && o.answers === "docs"),
  );
  assert.ok(
    overlaps.production.every((o) => o.broader === "*" || o.broader === "*.academorix.com"),
  );
});

test("a hostname in a generated file is a host some unit declared (the registry is the only source)", () => {
  const declared = new Set();
  for (const u of units) {
    const e = u.doc?.edge;
    if (!e) continue;
    for (const env of EDGE_ENVS) {
      const b = e[env] ?? {};
      for (const h of b.hosts?.exact ?? []) declared.add(h);
      for (const f of b.hosts?.families ?? []) declared.add(f.suffix);
      for (const r of b.routes ?? []) declared.add(r.pattern.replace(/\/.*$/, ""));
      for (const r of b.routes ?? []) if (r.probe) declared.add(r.probe);
      for (const [from, to] of Object.entries(b.redirects ?? {})) {
        declared.add(from);
        declared.add(to);
      }
      for (const h of [...(b.reserved ?? []), ...(b.excluded ?? []), ...(b.neverSwitched ?? [])])
        declared.add(h);
    }
  }
  for (const env of EDGE_ENVS) {
    const t = gen(`table.${env}.json`);
    const hosts = [
      ...Object.keys(t.table.exact),
      ...t.table.reserved,
      ...t.table.excluded,
      ...Object.keys(t.table.redirects),
      ...Object.values(t.table.redirects),
      ...t.table.families.map((f) => f.suffix),
      ...t.routes.map((r) => r.pattern.replace(/\/.*$/, "")),
      ...t.routes.map((r) => r.probe),
    ];
    for (const h of hosts) assert.ok(declared.has(h), `${env}: ${h} is in no unit's edge block`);
  }
});
