import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import {
  SITES_ENVS,
  sitesProbeProblems,
  sitesRouteProblems,
} from "../../src/core/deploy/functions/sites-routes.function.mjs";

const prod = { pattern: "*.academorix.site/*", script: "academorix-sites" };
const staging = { pattern: "*.academorix.online/*", script: "academorix-sites-staging" };

test("each environment names its own zone, wildcard, Worker and a probe host on that zone", () => {
  assert.equal(SITES_ENVS.prod.zone, "academorix.site");
  assert.equal(SITES_ENVS.prod.pattern, "*.academorix.site/*");
  assert.equal(SITES_ENVS.prod.probeHost, "routecheck.academorix.site");
  assert.equal(SITES_ENVS.staging.zone, "academorix.online");
  assert.equal(SITES_ENVS.staging.pattern, "*.academorix.online/*");
  assert.equal(SITES_ENVS.staging.probeHost, "routecheck.academorix.online");
  for (const want of Object.values(SITES_ENVS)) {
    assert.equal(want.pattern, `*.${want.zone}/*`);
    assert.ok(want.probeHost.endsWith(`.${want.zone}`), want.probeHost);
  }
});

test("the routes match apps/sites/renderer/wrangler.jsonc (production and env.staging)", () => {
  const wrangler = readFileSync(
    new URL("../../../../../apps/sites/renderer/wrangler.jsonc", import.meta.url),
    "utf8",
  );
  for (const want of Object.values(SITES_ENVS))
    assert.ok(
      wrangler.includes(`{ "pattern": "${want.pattern}", "zone_name": "${want.zone}" }`),
      `${want.pattern} on ${want.zone}`,
    );
});

test("routes in place for the environment: no problem", () => {
  assert.deepEqual(sitesRouteProblems("prod", [prod, staging]), []);
  assert.deepEqual(sitesRouteProblems("staging", [staging]), []);
});

test("a missing route is named, and another environment's route does not stand in", () => {
  assert.deepEqual(sitesRouteProblems("staging", [prod]), [
    "missing zone route *.academorix.online/* for Worker academorix-sites-staging",
  ]);
  assert.deepEqual(sitesRouteProblems("prod", []), [
    "missing zone route *.academorix.site/* for Worker academorix-sites",
  ]);
});

test("a route that points at the wrong Worker, or at none, is a problem", () => {
  assert.deepEqual(sitesRouteProblems("prod", [{ ...prod, script: "academorix-console" }]), [
    "zone route *.academorix.site/* points at academorix-console, not academorix-sites",
  ]);
  assert.deepEqual(sitesRouteProblems("staging", [{ pattern: staging.pattern }]), [
    "zone route *.academorix.online/* points at no Worker, not academorix-sites-staging",
  ]);
});

test("an unknown environment is refused", () => {
  assert.match(sitesRouteProblems("dev", [])[0], /unknown sites environment/);
});

test("a slug host that answers from the sites Worker is fine, even with a 404", () => {
  assert.deepEqual(sitesProbeProblems("a.academorix.site", { status: 404, body: "not found" }), []);
  assert.deepEqual(sitesProbeProblems("a.academorix.site", { status: 200, body: "<html>" }), []);
});

test("a slug host answered by the console, by 5xx, or by nobody fails", () => {
  assert.match(
    sitesProbeProblems("a.academorix.site", { status: 200, appHeader: "console" })[0],
    /console Worker/,
  );
  assert.match(
    sitesProbeProblems("a.academorix.site", { status: 200, body: "<title>Academorix Console" })[0],
    /console Worker/,
  );
  assert.match(sitesProbeProblems("a.academorix.site", { status: 522 })[0], /HTTP 522/);
  assert.match(sitesProbeProblems("a.academorix.site", null)[0], /did not answer/);
});
