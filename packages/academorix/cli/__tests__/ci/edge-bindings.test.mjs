#!/usr/bin/env node
/* ACA-2088 (staging deploy fix): the pre-deploy check that every Worker the edge binds exists in the account. A fake API stands in for Cloudflare. */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { parse } from "yaml";

import {
  boundServices,
  checkBindings,
  listWorkers,
  missingWorkers,
  parseJsonc,
  report,
} from "../../src/core/scripts/deploy/cf-edge-bindings.mjs";

const repo = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "..", "..");
const config = parseJsonc(
  readFileSync(join(repo, "workers", "platform", "edge", "wrangler.jsonc"), "utf8"),
);

// A made-up account id and token: the fake API checks the request carries them, nothing real is used.
const ACCOUNT = "acct-test-0001";
const TOKEN = "token-test-0001";

/** The Workers of the account as read on 29 Nov: every production target, no Oversight, no Pitch staging. */
const ACCOUNT_WORKERS = [
  "academorix-console",
  "academorix-console-staging",
  "academorix-docs",
  "academorix-docs-staging",
  "academorix-edge-staging",
  "academorix-operator",
  "academorix-operator-staging",
  "academorix-pitch",
  "academorix-sites",
  "academorix-sites-staging",
  "academorix-web",
  "academorix-web-staging",
  "academorix-hub",
  "academorix-internal",
  "academorix-investors",
];

/** A fake Cloudflare API: the Workers list, in pages of `pageSize`; records each request. */
function fakeApi(workers, { pageSize = 1000, status = 200, errors = [] } = {}) {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url, init });
    if (status !== 200)
      return { ok: false, status, json: async () => ({ success: false, errors, result: null }) };
    const u = new URL(url);
    const page = Number(u.searchParams.get("page") ?? "1");
    const slice = workers.slice((page - 1) * pageSize, page * pageSize);
    return {
      ok: true,
      status: 200,
      json: async () => ({
        success: true,
        errors: [],
        result: slice.map((id) => ({ id })),
        result_info: {
          page,
          per_page: pageSize,
          total_pages: Math.ceil(workers.length / pageSize),
        },
      }),
    };
  };
  return { fetchImpl, calls };
}

const run = (envName, api, cfg = config) =>
  checkBindings({ envName, config: cfg, fetchImpl: api.fetchImpl, token: TOKEN, account: ACCOUNT });

test("the bound services are read from the DEPLOYED block of each environment", () => {
  assert.deepEqual(
    boundServices(config, "production").map((b) => `${b.binding}:${b.service}`),
    [
      "CONSOLE:academorix-console",
      "WEB:academorix-web",
      "DOCS:academorix-docs",
      "OPS:academorix-operator",
      "SITES:academorix-sites",
      "PITCH:academorix-pitch",
    ],
  );
  // Staging binds five Workers: no Oversight (its Worker is missing) and no Pitch (one Worker, no staging host).
  assert.deepEqual(
    boundServices(config, "staging").map((b) => `${b.binding}:${b.service}`),
    [
      "CONSOLE:academorix-console-staging",
      "DOCS:academorix-docs-staging",
      "OPS:academorix-operator-staging",
      "WEB:academorix-web-staging",
      "SITES:academorix-sites-staging",
    ],
  );
  assert.throws(() => boundServices(config, "declared-staging"), /unknown environment/);
  assert.throws(() => boundServices({ env: {} }, "staging"), /no staging block/);
  assert.throws(
    () => boundServices({ services: [{ binding: "X" }] }, "production"),
    /needs a binding and a service name/,
  );
  assert.deepEqual(boundServices({ env: { staging: {} } }, "staging"), []);
});

test("the real config passes against the account as it is: every bound Worker exists, both environments", async () => {
  for (const envName of ["staging", "production"]) {
    const api = fakeApi(ACCOUNT_WORKERS);
    const result = await run(envName, api);
    assert.deepEqual(result.missing, [], envName);
    const { code, lines } = report(envName, result);
    assert.equal(code, 0);
    assert.match(
      lines[0],
      new RegExp(`${envName}: all ${result.bound.length} bound Workers exist`),
    );
  }
});

test("the staging block as it was (OVERSIGHT → academorix-oversight-staging) fails early and names the Worker", async () => {
  const before = structuredClone(config);
  before.env.staging.services.push({
    binding: "OVERSIGHT",
    service: "academorix-oversight-staging",
  });
  const result = await run("staging", fakeApi(ACCOUNT_WORKERS), before);
  assert.deepEqual(result.missing, [
    { binding: "OVERSIGHT", service: "academorix-oversight-staging" },
  ]);
  const { code, lines } = report("staging", result);
  assert.equal(code, 1);
  assert.match(lines[0], /staging: refused: 1 bound Worker is not in the account/);
  assert.ok(lines.includes("  OVERSIGHT → academorix-oversight-staging"));
});

test("production: every missing Worker is named, in declared order, and the others are not", async () => {
  const api = fakeApi(
    ACCOUNT_WORKERS.filter((w) => w !== "academorix-pitch" && w !== "academorix-docs"),
  );
  const result = await run("production", api);
  assert.deepEqual(
    result.missing.map((m) => m.service),
    ["academorix-docs", "academorix-pitch"],
  );
  const { code, lines } = report("production", result);
  assert.equal(code, 1);
  assert.match(lines[0], /2 bound Workers are not in the account/);
  assert.deepEqual(lines.slice(1, 3), ["  DOCS → academorix-docs", "  PITCH → academorix-pitch"]);
  assert.equal(
    lines.some((l) => l.includes("academorix-web")),
    false,
  );
});

test("an environment's own Workers do not satisfy the other's bindings (staging names are not production names)", () => {
  const onlyStaging = new Set(ACCOUNT_WORKERS.filter((w) => w.endsWith("-staging")));
  assert.deepEqual(
    missingWorkers(boundServices(config, "production"), onlyStaging).map((m) => m.service),
    [
      "academorix-console",
      "academorix-web",
      "academorix-docs",
      "academorix-operator",
      "academorix-sites",
      "academorix-pitch",
    ],
  );
  assert.deepEqual(missingWorkers(boundServices(config, "staging"), onlyStaging), []);
});

test("the Workers list is read with the deploy token on the account's scripts path, and pages are followed", async () => {
  const api = fakeApi(ACCOUNT_WORKERS, { pageSize: 4 });
  const names = await listWorkers({ fetchImpl: api.fetchImpl, token: TOKEN, account: ACCOUNT });
  assert.deepEqual([...names].sort(), [...ACCOUNT_WORKERS].sort());
  assert.equal(api.calls.length, Math.ceil(ACCOUNT_WORKERS.length / 4));
  assert.equal(
    api.calls[0].url,
    `https://api.cloudflare.com/client/v4/accounts/${ACCOUNT}/workers/scripts`,
  );
  for (const c of api.calls) {
    assert.equal(c.init.method, "GET", "read only");
    assert.equal(c.init.headers.Authorization, `Bearer ${TOKEN}`);
    assert.equal(c.init.body, undefined);
  }
});

test("a list that cannot be read fails closed, and its message names neither the token nor the account", async () => {
  const api = fakeApi([], {
    status: 403,
    errors: [{ code: 10000, message: "Authentication error" }],
  });
  await assert.rejects(
    () => run("staging", api),
    (e) =>
      e instanceof Error &&
      /HTTP 403 10000 Authentication error/.test(e.message) &&
      !e.message.includes(TOKEN) &&
      !e.message.includes(ACCOUNT),
  );
});

test("an account with no Workers at all reports every bound Worker missing", async () => {
  const result = await run("staging", fakeApi([]));
  assert.equal(result.missing.length, result.bound.length);
  assert.equal(report("staging", result).code, 1);
});

test("frontends.yml: the edge job checks the bound Workers before it deploys, in both environments", () => {
  const wf = parse(readFileSync(join(repo, ".github", "workflows", "frontends.yml"), "utf8"));
  const steps = wf.jobs.edge.steps;
  const at = (re) => steps.findIndex((s) => re.test(s.run ?? ""));
  const check = at(/cf-edge-bindings\.mjs "\$EDGE_ENV"/);
  const deploy = at(/wrangler deploy/);
  assert.ok(check > -1, "the check step exists");
  assert.ok(deploy > -1, "the deploy step exists");
  assert.ok(check < deploy, "the check runs before wrangler deploy");
  assert.equal(steps[check].if, "steps.guard.outputs.ok == 'true'");
  // It reads the credentials the job already sets for the deploy; no new secret.
  assert.match(wf.jobs.edge.env.CLOUDFLARE_API_TOKEN, /secrets\.CLOUDFLARE_API_TOKEN/);
  assert.match(wf.jobs.edge.env.CLOUDFLARE_ACCOUNT_ID, /secrets\.CLOUDFLARE_ACCOUNT_ID/);
  assert.ok(
    wf.on.push.paths.includes(
      "packages/academorix/cli/src/core/scripts/deploy/cf-edge-bindings.mjs",
    ),
  );
  const runway = readFileSync(join(repo, "workers", "platform", "edge", "runway.yaml"), "utf8");
  assert.match(
    runway,
    /packages\/academorix\/cli\/src\/core\/scripts\/deploy\/cf-edge-bindings\.mjs/,
  );
});
