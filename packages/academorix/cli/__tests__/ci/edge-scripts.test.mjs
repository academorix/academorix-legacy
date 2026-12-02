#!/usr/bin/env node
/* ACA-2088: the edge's route takeover / hand-back plan and the post-move host check's verdict. */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parse } from "yaml";

import {
  planRoutes,
  productionScope,
  refuseProductionTouch,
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
  // t5c: the deploy runner line in box-gate.yml (GitHub-hosted today; deploy-runner.test.mjs pins both states).
  assert.equal(job["runs-on"], "${{ needs.box-gate.outputs.deploy-runner }}");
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

// --- ACA-2088: the staging route step refuses any production pattern ------------------------------------

const prodScope = productionScope(
  [
    { pattern: "help.academorix.com/*", fallback: null },
    { pattern: "*.academorix.com/*", fallback: "academorix-console" },
  ],
  "academorix-edge",
);

test("staging guard: a clean staging plan is accepted", () => {
  const changes = [
    { op: "create", pattern: "staging.help.academorix.com/*", script: "academorix-edge-staging" },
    { op: "update", id: "r1", pattern: "apps-staging.academorix.com/*", script: null },
  ];
  assert.deepEqual(
    refuseProductionTouch({ changes, owned: ["staging.help.academorix.com/*"], ...prodScope }),
    [],
  );
});

test("staging guard: an owned production pattern is refused, even with no change planned", () => {
  const errors = refuseProductionTouch({
    changes: [],
    owned: ["staging.help.academorix.com/*", "*.academorix.com/*"],
    ...prodScope,
  });
  assert.equal(errors.length, 1);
  assert.match(errors[0], /\*\.academorix\.com\/\* is a production pattern/);
});

test("staging guard: a change to a production pattern, or one aimed at a production Worker, is refused", () => {
  const touch = refuseProductionTouch({
    changes: [{ op: "update", id: "r1", pattern: "help.academorix.com/*", script: null }],
    owned: [],
    ...prodScope,
  });
  assert.equal(touch.length, 1);
  assert.match(touch[0], /would touch a production pattern/);
  const aimed = refuseProductionTouch({
    changes: [
      { op: "update", id: "r2", pattern: "staging.academorix.com/*", script: "academorix-edge" },
      {
        op: "update",
        id: "r3",
        pattern: "staging.ops.academorix.com/*",
        script: "academorix-console",
      },
    ],
    owned: [],
    ...prodScope,
  });
  assert.equal(aimed.length, 2);
  assert.match(aimed[0], /production Worker academorix-edge/);
  assert.match(aimed[1], /production Worker academorix-console/);
});

test("staging guard: the real tables keep staging inside staging", async () => {
  const { ROUTES, EDGE_WORKER } =
    await import("../../../../../workers/platform/edge/src/functions/table.function.ts");
  const { OWNED } =
    await import("../../../../../workers/platform/edge/src/functions/owned.function.ts");
  const scope = productionScope(ROUTES.production, EDGE_WORKER.production);
  // The real plan against an empty zone: every owned pattern is staging's own.
  const { changes } = planRoutes({
    zoneRoutes: [],
    catalogue: ROUTES.staging,
    owned: OWNED.staging,
    edge: EDGE_WORKER.staging,
  });
  assert.equal(changes.length, OWNED.staging.length);
  assert.deepEqual(refuseProductionTouch({ changes, owned: OWNED.staging, ...scope }), []);
  // No staging fallback is a production Worker.
  for (const r of ROUTES.staging)
    assert.ok(!r.fallback || !scope.productionWorkers.has(r.fallback));
  // If the zone held a staging-edge route on a shared host (api.*, downloads.* ...), the hand-back
  // is a change to a production pattern: refused, not applied.
  const shared = ROUTES.staging.filter((r) => scope.productionPatterns.has(r.pattern));
  assert.ok(shared.length > 0);
  const handBack = planRoutes({
    zoneRoutes: shared.map((r, i) => ({
      id: `r${i}`,
      pattern: r.pattern,
      script: EDGE_WORKER.staging,
    })),
    catalogue: ROUTES.staging,
    owned: [],
    edge: EDGE_WORKER.staging,
  });
  const errors = refuseProductionTouch({ changes: handBack.changes, owned: [], ...scope });
  assert.equal(errors.length, shared.length);
});

// The script end to end, with the Cloudflare API replaced by a stub fetch (a preloaded module):
// no network, nothing written to a zone. Every call it would make is recorded.
const stubDir = mkdtempSync(join(tmpdir(), "cf-edge-routes-"));
after(() => rmSync(stubDir, { recursive: true, force: true }));
const PRELOAD = `
import { appendFileSync } from "node:fs";
const routes = JSON.parse(process.env.STUB_CF_ROUTES ?? "[]");
globalThis.fetch = async (url, init = {}) => {
  const u = new URL(url);
  const method = init.method ?? "GET";
  appendFileSync(process.env.STUB_CF_CALLS, method + " " + u.pathname + "\\n");
  const reply = (result, more = {}) =>
    new Response(JSON.stringify({ success: true, result, ...more }), { status: 200 });
  if (method === "GET" && u.pathname === "/client/v4/zones")
    return reply([{ id: "z1", account: { id: process.env.CLOUDFLARE_ACCOUNT_ID } }]);
  if (method === "GET" && u.pathname === "/client/v4/zones/z1/workers/routes")
    return reply(routes, { result_info: { total_pages: 1 } });
  if (method === "POST" || method === "PUT") return reply({});
  return new Response("{}", { status: 404 });
};
`;
writeFileSync(join(stubDir, "stub-fetch.mjs"), PRELOAD);
let cliRuns = 0;
function routesCli(args, zoneRoutes) {
  const calls = join(stubDir, `calls-${++cliRuns}.log`);
  writeFileSync(calls, "");
  const r = spawnSync(
    process.execPath,
    [
      "--no-warnings",
      "--import",
      pathToFileURL(join(stubDir, "stub-fetch.mjs")).href,
      join(
        repo,
        "packages",
        "academorix",
        "cli",
        "src",
        "core",
        "scripts",
        "deploy",
        "cf-edge-routes.script.mjs",
      ),
      ...args,
    ],
    {
      encoding: "utf8",
      env: {
        ...process.env,
        CLOUDFLARE_API_TOKEN: "stub-not-a-token",
        CLOUDFLARE_ACCOUNT_ID: "0123456789abcdef0123456789abcdef",
        STUB_CF_CALLS: calls,
        STUB_CF_ROUTES: JSON.stringify(zoneRoutes),
      },
    },
  );
  const made = readFileSync(calls, "utf8").split("\n").filter(Boolean);
  return {
    rc: r.status,
    out: r.stdout + r.stderr,
    writes: made.filter((c) => c.startsWith("POST ") || c.startsWith("PUT ")),
  };
}

test("cf-edge-routes staging --check-only: prints the plan and writes nothing", async () => {
  const { OWNED } =
    await import("../../../../../workers/platform/edge/src/functions/owned.function.ts");
  const { rc, out, writes } = routesCli(["staging", "--check-only"], []);
  assert.equal(rc, 0, out);
  assert.equal(out.match(/^would create /gm).length, OWNED.staging.length);
  assert.deepEqual(writes, []);
  assert.doesNotMatch(out, /stub-not-a-token|0123456789abcdef0123456789abcdef/);
});

test("cf-edge-routes staging: the real run writes one route per owned pattern", async () => {
  const { OWNED } =
    await import("../../../../../workers/platform/edge/src/functions/owned.function.ts");
  const { rc, out, writes } = routesCli(["staging"], []);
  assert.equal(rc, 0, out);
  assert.equal(writes.length, OWNED.staging.length);
  assert.ok(writes.every((w) => w.startsWith("POST ")));
});

test("cf-edge-routes staging: a plan that touches a production pattern is refused, with and without --check-only", () => {
  // A production host's route still pointed at the staging edge: handing it back would be a write to a
  // production pattern, so the whole run is refused before anything is written.
  const zone = [{ id: "r9", pattern: "api.academorix.com/*", script: "academorix-edge-staging" }];
  for (const args of [["staging", "--check-only"], ["staging"]]) {
    const { rc, out, writes } = routesCli(args, zone);
    assert.equal(rc, 1, out);
    assert.match(out, /cf-edge-routes: refused:/);
    assert.match(out, /api\.academorix\.com\/\* would touch a production pattern/);
    assert.deepEqual(writes, []);
  }
});

test("cf-edge-routes staging: a second run changes nothing", async () => {
  const { OWNED } =
    await import("../../../../../workers/platform/edge/src/functions/owned.function.ts");
  const zone = OWNED.staging.map((pattern, i) => ({
    id: `r${i}`,
    pattern,
    script: "academorix-edge-staging",
  }));
  const { rc, out, writes } = routesCli(["staging"], zone);
  assert.equal(rc, 0, out);
  assert.deepEqual(writes, []);
  assert.match(out, /0 change\(s\) made/);
});

test("the box edge target and the CI edge job run the same route script", () => {
  const wf = parse(readFileSync(join(repo, ".github", "workflows", "frontends.yml"), "utf8"));
  const ci = wf.jobs.edge.steps.map((s) => s.run ?? "").join("\n");
  const box = readFileSync(
    join(
      repo,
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
  // CI runs it through the CLI command (Window B), whose one step is the same script
  assert.match(
    ci,
    /node packages\/academorix\/cli\/bin\/academorix\.mjs deploy cf-edge-routes "\$EDGE_ENV"/,
  );
  assert.match(
    readFileSync(
      join(repo, "packages/academorix/cli/src/core/commands/deploy/cf-edge-routes.command.mjs"),
      "utf8",
    ),
    /"@repo\/packages\/academorix\/cli\/src\/core\/scripts\/deploy\/cf-edge-routes\.script\.mjs"/,
  );
  assert.match(
    box,
    /node packages\/academorix\/cli\/src\/core\/scripts\/deploy\/cf-edge-routes\.script\.mjs staging --check-only/,
  );
  assert.match(
    box,
    /node packages\/academorix\/cli\/src\/core\/scripts\/deploy\/cf-edge-routes\.script\.mjs staging \|\| return 1/,
  );
  // The bindings check is the same script on both sides too.
  assert.match(ci, /cf-edge-bindings\.mjs "\$EDGE_ENV"/);
  assert.match(box, /cf-edge-bindings\.mjs "\$edge_env"/);
});
