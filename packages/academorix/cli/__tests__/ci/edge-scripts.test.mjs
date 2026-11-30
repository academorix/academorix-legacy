#!/usr/bin/env node
/* ACA-2088: the edge's route takeover / hand-back plan and the post-move host check's verdict. */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { parse } from "yaml";

import {
  planRoutes,
  zoneLookupPath,
} from "../../src/core/scripts/deploy/cf-edge-routes.script.mjs";
import {
  judge,
  percentile,
  statusOk,
} from "../../src/core/scripts/deploy/edge-host-check.script.mjs";

const repo = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "..", "..");

const catalogue = [
  { pattern: "help.academorix.com/*", fallback: null },
  { pattern: "*.sites.academorix.com/*", fallback: "academorix-sites" },
  { pattern: "*.academorix.com/*", fallback: "academorix-console" },
];
const edge = "academorix-edge";

test("a moved host's exclusion route is pointed at the edge; a missing one is created", () => {
  const { changes, errors } = planRoutes({
    zoneRoutes: [{ id: "r1", pattern: "help.academorix.com/*" }],
    catalogue,
    owned: ["help.academorix.com/*", "*.sites.academorix.com/*"],
    edge,
  });
  assert.deepEqual(errors, []);
  assert.deepEqual(
    changes.map(({ op, id, pattern, script }) => ({ op, id, pattern, script })),
    [
      { op: "update", id: "r1", pattern: "help.academorix.com/*", script: edge },
      { op: "create", id: undefined, pattern: "*.sites.academorix.com/*", script: edge },
    ],
  );
});

test("taking a host off the list hands its route back: no Worker, or the named app Worker", () => {
  const { changes } = planRoutes({
    zoneRoutes: [
      { id: "r1", pattern: "help.academorix.com/*", script: edge },
      { id: "r2", pattern: "*.sites.academorix.com/*", script: edge },
      { id: "r3", pattern: "*.academorix.com/*", script: "academorix-console" },
    ],
    catalogue,
    owned: [],
    edge,
  });
  assert.deepEqual(
    changes.map(({ id, script }) => ({ id, script })),
    [
      { id: "r1", script: null },
      { id: "r2", script: "academorix-sites" },
    ],
  );
});

test("a second run changes nothing; routes outside the catalogue are never touched", () => {
  const { changes } = planRoutes({
    zoneRoutes: [
      { id: "r1", pattern: "help.academorix.com/*", script: edge },
      { id: "r9", pattern: "ops.academorix.com/*", script: edge },
      { id: "r8", pattern: "api.academorix.com/*" },
    ],
    catalogue,
    owned: ["help.academorix.com/*"],
    edge,
  });
  assert.deepEqual(changes, []);
});

test("an owned pattern outside the catalogue, or a doubled zone route, refuses the whole run", () => {
  assert.equal(
    planRoutes({ zoneRoutes: [], catalogue, owned: ["x.academorix.com/*"], edge }).errors.length,
    1,
  );
  const twice = [
    { id: "a", pattern: "help.academorix.com/*" },
    { id: "b", pattern: "help.academorix.com/*" },
  ];
  const r = planRoutes({ zoneRoutes: twice, catalogue, owned: ["help.academorix.com/*"], edge });
  assert.equal(r.errors.length, 1);
  assert.deepEqual(r.changes, []);
});

test("the real table and owned lists plan cleanly against an empty zone", async () => {
  const { ROUTES, EDGE_WORKER } =
    await import("../../../../../workers/platform/edge/src/functions/table.function.ts");
  const { OWNED } =
    await import("../../../../../workers/platform/edge/src/functions/owned.function.ts");
  for (const env of ["staging", "production"]) {
    const { changes, errors } = planRoutes({
      zoneRoutes: [],
      catalogue: ROUTES[env],
      owned: OWNED[env],
      edge: EDGE_WORKER[env],
    });
    assert.deepEqual(errors, []);
    assert.equal(changes.length, OWNED[env].length);
  }
});

test("host check: statuses per expectation", () => {
  assert.ok(
    statusOk("2xx-3xx", 200) &&
      statusOk("2xx-3xx", 307) &&
      !statusOk("2xx-3xx", 404) &&
      !statusOk("2xx-3xx", 0),
  );
  assert.ok(statusOk("404", 404) && !statusOk("404", 200));
  assert.ok(statusOk("below-500", 404) && !statusOk("below-500", 502) && !statusOk("below-500", 0));
});

test("host check: fails on errors, on answers not from the edge, and over the latency budget", () => {
  const limits = { budgetMs: 1500, maxMs: 6000 };
  const ok = Array.from({ length: 10 }, () => ({ status: 200, ms: 120, edge: "docs" }));
  assert.deepEqual(judge(ok, "2xx-3xx", limits), []);
  assert.equal(
    judge([...ok.slice(1), { status: 502, ms: 100, edge: "docs" }], "2xx-3xx", limits).length,
    1,
  );
  assert.match(
    judge([...ok.slice(1), { status: 200, ms: 100, edge: null }], "2xx-3xx", limits)[0],
    /not served by the edge/,
  );
  assert.match(
    judge(
      ok.map((s) => ({ ...s, ms: 1600 })),
      "2xx-3xx",
      limits,
    )[0],
    /p90 1600 ms/,
  );
  // ACA-2183: one slow request in ten is tolerated by the p90 while under the max ...
  assert.deepEqual(
    judge([...ok.slice(1), { status: 200, ms: 3500, edge: "docs" }], "2xx-3xx", limits),
    [],
  );
  // ... two are not, and a single hang over the max still fails.
  assert.match(
    judge(
      [
        ...ok.slice(2),
        ...Array.from({ length: 2 }, () => ({ status: 200, ms: 3500, edge: "docs" })),
      ],
      "2xx-3xx",
      limits,
    )[0],
    /p90 3500 ms/,
  );
  assert.match(
    judge([...ok.slice(1), { status: 200, ms: 6500, edge: "docs" }], "2xx-3xx", limits)[0],
    /slowest 6500 ms/,
  );
  assert.equal(percentile([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 90), 9);
  assert.equal(percentile([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 50), 5);
  assert.equal(percentile([7], 90), 7);
});

test("frontends.yml: the edge job deploys staging on main and production only behind approve-production", () => {
  const wf = parse(readFileSync(join(repo, ".github", "workflows", "frontends.yml"), "utf8"));
  const job = wf.jobs.edge;
  assert.ok(job, "edge job exists");
  assert.equal(job["runs-on"], "ubuntu-latest");
  assert.ok([].concat(job.needs).includes("approve-production"));
  assert.match(job.if, /needs\.approve-production\.result == 'success'/);
  assert.match(job.if, /github\.ref == 'refs\/heads\/main'/);
  const runs = job.steps.map((s) => s.run ?? "").join("\n");
  assert.match(runs, /deploy cf-edge-routes "\$EDGE_ENV"/);
  assert.match(runs, /deploy edge-host-check "\$EDGE_ENV"/);
  assert.match(runs, /deploy cf-host-routes academorix\.com --check-only/);
  assert.ok(wf.on.workflow_dispatch.inputs.target.options.includes("edge"));
  assert.match(wf.jobs.deploy.if, /inputs\.target != 'edge'/);
});

test("cf-edge-routes: the zone is looked up by name and account id; the edge job passes the account", () => {
  assert.equal(
    zoneLookupPath("academorix.com", "abc123"),
    "/zones?name=academorix.com&account.id=abc123",
  );
  assert.throws(() => zoneLookupPath("academorix.com", ""), /account id is required/);
  assert.throws(() => zoneLookupPath("academorix.com", undefined), /account id is required/);
  const wf = parse(readFileSync(join(repo, ".github", "workflows", "frontends.yml"), "utf8"));
  assert.match(wf.jobs.edge.env.CLOUDFLARE_ACCOUNT_ID, /secrets\.CLOUDFLARE_ACCOUNT_ID/);
});
