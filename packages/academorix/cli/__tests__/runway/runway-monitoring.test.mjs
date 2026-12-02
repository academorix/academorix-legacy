#!/usr/bin/env node
/*
 * ACA-3026: monitoring declared in runway.yaml (ADR 0084 section 12). On small made-up units: an unmonitored cron or
 * endpoint fails, an opt-out with a written reason passes and one without fails, a secret value is refused, the plan
 * resolves severity and routing and counts against the Better Stack free plan, gen writes and `--check` catches a
 * hand edit, the reconcile client sends only GET, and apply never deletes. On the real tree: the committed
 * .generated/monitoring/ is current and says what infra/platform/config/betterstack.json says.
 */
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { stringify } from "yaml";

import {
  loadSchema,
  loadUnits,
  validate,
} from "../../src/core/runway/functions/runway-lib.function.mjs";
import {
  budgetOf,
  buildMonitoring,
  discoverCrons,
  exposedHosts,
  isReason,
  monitoringFiles,
  monitoringFindings,
  PRODUCTION_MONITOR_STATE,
  ROUTING,
} from "../../src/core/runway/src/functions/monitoring.function.mjs";
import {
  createClient,
  diffBetterStack,
  monitorAttributes,
} from "../../src/core/runway/src/functions/monitoring-tools.function.mjs";
import { runGenMonitoring } from "../../src/core/scripts/gen/monitoring.script.mjs";
import { applySteps } from "../../src/core/scripts/monitoring/apply.script.mjs";
import { reconcile } from "../../src/core/scripts/monitoring/reconcile.script.mjs";

const repo = resolve(dirname(fileURLToPath(import.meta.url)), "../../../../..");

const REASON = "a missed run is caught up by the next one";
const health = (key, extra = {}) => ({
  key,
  name: `Check ${key}`,
  severity: "SEV1",
  urls: { staging: `https://staging.${key}.example.com`, production: `https://${key}.example.com` },
  ...extra,
});
const unit = (name, monitoring, { hosts = [`${name}.example.com`] } = {}) => ({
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
      staging: { trigger: "a push", target: `${name}-staging`, approval: "none", hosts: [] },
      production: { trigger: "a push", target: name, approval: "none", hosts },
    },
    ...(monitoring === undefined ? {} : { monitoring }),
  },
});
const ids = (findings) => findings.map((f) => `${f.id} ${f.file}: ${f.message}`);
const errors = (units, opts) =>
  buildMonitoring(units, opts).findings.filter((f) => f.level === "error");

test("a unit that serves a host must declare a health check, or opt out with a written reason (O1)", () => {
  assert.match(
    ids(errors([unit("api", { severity: "SEV2" })])).join("\n"),
    /O1 .*serves production: api\.example\.com/,
  );
  assert.deepEqual(errors([unit("api", { health: [health("api")] })]), []);
  assert.deepEqual(
    errors([unit("api", { optOut: { health: "hosted and watched by the vendor itself" } })]),
    [],
  );
  assert.match(
    ids(errors([unit("api", { optOut: { health: "none" } })])).join("\n"),
    /O1 .*written reason/,
  );
  // A placeholder host or a planned environment is not an endpoint.
  assert.deepEqual(exposedHosts(unit("x", undefined, { hosts: ["pr<N>-x.example.com"] }).doc), []);
});

test("an unmonitored cron fails; an opt-out with a reason passes; an opt-out without a reason fails (O2)", () => {
  const crons = { api: ["api-sweep", "api-relay"] };
  const watched = { health: [health("api")] };
  const match = assert.match;
  match(
    ids(errors([unit("api", watched)], { crons })).join("\n"),
    /O2 .*cron api-sweep .*has no heartbeat[\s\S]*O2 .*cron api-relay .*has no heartbeat/,
  );
  const beat = { cron: "api-relay", secret: "HeartbeatApiRelay", period: 60, grace: 300 };
  const optedOut = { heartbeat: "none", crons: ["api-sweep"], reason: REASON };
  assert.deepEqual(
    errors([unit("api", { ...watched, heartbeats: [beat, optedOut] })], { crons }),
    [],
  );
  match(
    ids(
      errors(
        [
          unit("api", {
            ...watched,
            heartbeats: [beat, { heartbeat: "none", crons: ["api-sweep"] }],
          }),
        ],
        { crons },
      ),
    ).join("\n"),
    /O2 .*heartbeat: none for api-sweep needs a written reason/,
  );
  match(
    ids(
      errors([unit("api", { ...watched, heartbeats: [beat, { ...optedOut, reason: "todo" }] })], {
        crons,
      }),
    ).join("\n"),
    /O2 .*needs a written reason/,
  );
  // A cron the code no longer has, and a cron listed twice.
  const stale = { ...optedOut, crons: ["api-sweep", "api-gone"] };
  match(
    ids(errors([unit("api", { ...watched, heartbeats: [beat, stale] })], { crons })).join("\n"),
    /O2 .*api-gone, which the unit's code does not have/,
  );
  const twice = { ...optedOut, crons: ["api-sweep", "api-relay"] };
  match(
    ids(errors([unit("api", { ...watched, heartbeats: [beat, twice] })], { crons })).join("\n"),
    /O2 .*api-relay is listed 2 times/,
  );
});

test("a secret value instead of a name is refused (O3), and so is one key claimed by two units", () => {
  const crons = { api: ["api-relay"] };
  const url = "https://uptime.betterstack.com/api/v1/heartbeat/fake-heartbeat-id";
  const bad = {
    health: [health("api")],
    heartbeats: [{ cron: "api-relay", secret: url, period: 60, grace: 60 }],
  };
  const out = ids(errors([unit("api", bad)], { crons })).join("\n");
  assert.match(out, /O3 .*looks like a secret value/);
  assert.match(out, /O3 .*secret must be the NAME/);
  const dsn = {
    health: [health("api")],
    sentry: {
      project: "api",
      platform: "web",
      dsn: "https://fake-public-key@errors.example.com/1",
      pii: "none",
    },
  };
  assert.match(ids(errors([unit("api", dsn)])).join("\n"), /O3 .*sentry\.dsn must be the NAME/);
  const two = [unit("api", { health: [health("api")] }), unit("web", { health: [health("api")] })];
  assert.match(
    ids(errors(two)).join("\n"),
    /O3 .*already api's in (staging|production); one monitor, one owner/,
  );
  assert.match(
    ids(errors([unit("api", { health: [health("api", { check: "keyword" })] })])).join("\n"),
    /O3 .*a keyword check needs its keyword/,
  );
});

test("the rules only run once a unit declares monitoring, and a written reason is a sentence", () => {
  assert.deepEqual(monitoringFindings([unit("api", undefined)], { crons: { api: ["x"] } }), []);
  assert.ok(
    monitoringFindings([unit("api", undefined), unit("web", { health: [health("web")] })], {
      crons: { api: ["x"] },
    }).length > 0,
  );
  for (const s of ["none", "n/a", "TODO", "tbd", "short", ""]) assert.equal(isReason(s), false, s);
  assert.equal(isReason(REASON), true);
});

test("the plan resolves severity and routing, caps staging at SEV3 and names secrets only", () => {
  const crons = { api: ["api-relay"] };
  const m = {
    severity: "SEV2",
    health: [health("api", { maintenance: "auto" }), health("docs", { severity: undefined })],
    heartbeats: [
      { cron: "api-relay", secret: "HeartbeatApiRelay", period: 60, grace: 300, severity: "SEV1" },
    ],
  };
  const { plan, findings } = buildMonitoring([unit("api", m)], { crons });
  assert.deepEqual(
    findings.filter((f) => f.level === "error"),
    [],
  );
  const prod = plan.environments.production.monitors.find((x) => x.key === "api");
  const stg = plan.environments.staging.monitors.find((x) => x.key === "api");
  assert.equal(prod.severity, "SEV1");
  assert.deepEqual(prod.routing, ROUTING.SEV1);
  assert.equal(prod.maintenance, "auto");
  assert.equal(stg.severity, "SEV3");
  assert.equal(
    plan.environments.production.monitors.find((x) => x.key === "docs").severity,
    "SEV2",
  );
  assert.deepEqual(
    plan.environments.production.heartbeats.map((h) => h.cron),
    ["api-relay"],
  );
  assert.deepEqual(plan.environments.staging.heartbeats, []); // production only unless it says otherwise
  assert.deepEqual(plan.secrets, ["HeartbeatApiRelay"]);
  assert.deepEqual(plan.crons.api, { total: 1, heartbeat: 1, optedOut: 0 });
});

test("the count against the free plan keeps the most severe first and says which to drop or merge", () => {
  const keys = ["a", "b", "c", "d", "e", "f"];
  const m = { health: keys.map((k, i) => health(k, { severity: i < 2 ? "SEV1" : "SEV2" })) };
  m.health.push({
    key: "a-deep",
    name: "A deep",
    severity: "SEV2",
    urls: { production: "https://a.example.com/deep" },
  });
  const { plan, budget } = buildMonitoring([unit("api", m)]);
  assert.equal(budget.monitors, 13);
  assert.equal(budget.over, 3);
  assert.deepEqual(budget.keep.slice(0, 2), ["production/a", "production/b"]);
  assert.ok(budget.keep.includes("production/a-deep"));
  assert.ok(
    budget.dropOrMerge.every((d) => d.id.startsWith("staging/") && /staging twin/.test(d.advice)),
  );
  const tight = budgetOf(plan, 1);
  assert.match(
    tight.dropOrMerge.find((d) => d.id === "production/a-deep").advice,
    /merge into production\/a/,
  );
  const warn = buildMonitoring([unit("api", m)]).findings.find((f) => f.id === "O4");
  assert.equal(warn.level, "warn");
});

test("crons are read from the code: Encore CronJob ids and wrangler triggers, never tests", () => {
  const root = mkdtempSync(join(tmpdir(), "runway-monitoring-crons-"));
  const put = (p, text) => {
    mkdirSync(dirname(join(root, p)), { recursive: true });
    writeFileSync(join(root, p), text);
  };
  put(
    "apps/api/src/cron.ts",
    'export const a = new CronJob("api-sweep", { every: "1h", endpoint: x });\n',
  );
  put("apps/api/src/__tests__/cron.test.ts", 'new CronJob("in-a-test", {});\n');
  put("apps/api/src/notes.ts", "// every `new CronJob(` is listed in the catalogue\n");
  put(
    "apps/api/wrangler.jsonc",
    '{ "triggers": { "crons": ["*/5 * * * *"] }, "env": { "staging": { "triggers": { "crons": ["*/5 * * * *"] } } } }\n',
  );
  const found = discoverCrons(root, unit("api", {}));
  assert.deepEqual(
    found.map((c) => c.name),
    ["api-sweep", "wrangler:*/5 * * * *"],
  );
});

test("gen writes .generated/monitoring and --check fails on a hand edit, then passes after a regeneration", () => {
  const root = mkdtempSync(join(tmpdir(), "runway-monitoring-gen-"));
  const put = (p, text) => {
    mkdirSync(dirname(join(root, p)), { recursive: true });
    writeFileSync(join(root, p), text);
  };
  const u = unit("api", {
    health: [health("api")],
    heartbeats: [{ heartbeat: "none", crons: ["api-sweep"], reason: REASON }],
  });
  put("apps/api/runway.yaml", stringify(u.doc));
  put("apps/api/src/cron.ts", 'new CronJob("api-sweep", { every: "1h" });\n');
  const first = runGenMonitoring({ root });
  assert.equal(first.ok, true, first.lines.join("\n"));
  assert.equal(runGenMonitoring({ root, check: true }).ok, true);
  const p = join(root, ".generated/monitoring/plan.json");
  writeFileSync(
    p,
    readFileSync(p, "utf8").replace("https://api.example.com", "https://planted.example.com"),
  );
  const stale = runGenMonitoring({ root, check: true });
  assert.equal(stale.ok, false);
  assert.match(stale.lines.join("\n"), /stale: \.generated\/monitoring\/plan\.json/);
  runGenMonitoring({ root });
  assert.equal(runGenMonitoring({ root, check: true }).ok, true);
  // A new cron with no heartbeat stops gen before it writes anything.
  put("apps/api/src/more.ts", 'new CronJob("api-new", { every: "1h" });\n');
  const planted = runGenMonitoring({ root });
  assert.equal(planted.ok, false);
  assert.match(planted.lines.join("\n"), /O2 .*cron api-new/);
});

test("the schema accepts the block and refuses an unknown field", () => {
  const schema = loadSchema(repo, "unit-v2");
  const m = {
    severity: "SEV2",
    health: [
      health("api", { check: "keyword", keyword: '"ok":true', interval: 180, maintenance: "auto" }),
    ],
    heartbeats: [
      {
        cron: "api-relay",
        name: "Relay",
        secret: "HeartbeatApiRelay",
        period: 60,
        grace: 300,
        environments: ["production"],
      },
      { heartbeat: "none", crons: ["api-sweep"], reason: REASON },
    ],
    sentry: {
      project: "academorix-api",
      platform: "node",
      dsn: "SENTRY_DSN",
      tracesSampleRate: 0,
      pii: "none",
    },
  };
  assert.deepEqual(validate(unit("api", m).doc, schema), []);
  assert.ok(
    validate(unit("api", { ...m, pager: "x" }).doc, schema).some((e) =>
      /monitoring\.pager: unknown property/.test(e),
    ),
  );
  assert.ok(validate(unit("api", { ...m, severity: "P1" }).doc, schema).length > 0);
});

test("the reconcile client sends only GET: any other method throws before fetch is called", async () => {
  let calls = 0;
  const fetchImpl = async () => {
    calls += 1;
    return { ok: true, text: async () => "{}", headers: { get: () => null } };
  };
  const client = createClient({ fetchImpl, authorization: "Bearer fake-token" });
  for (const method of ["POST", "PATCH", "PUT", "DELETE", "post"])
    await assert.rejects(
      client.request(method, "https://uptime.betterstack.com/api/v2/monitors"),
      /read-only client/,
    );
  assert.equal(calls, 0);
  await client.request("GET", "https://uptime.betterstack.com/api/v2/monitors");
  assert.equal(calls, 1);
});

test("reconcile reads with GET only, reports a tool without a token as not read, and never prints a token", async () => {
  const root = mkdtempSync(join(tmpdir(), "runway-monitoring-reconcile-"));
  const { plan, budget } = buildMonitoring([
    unit("api", {
      health: [health("api")],
      sentry: { project: "academorix-api", platform: "web", dsn: "VITE_SENTRY_DSN", pii: "none" },
    }),
  ]);
  mkdirSync(join(root, ".generated/monitoring"), { recursive: true });
  for (const [name, text] of Object.entries(monitoringFiles({ plan, budget })))
    writeFileSync(join(root, ".generated/monitoring", name), text);
  const methods = [];
  const fetchImpl = async (url, init) => {
    methods.push(init.method);
    const body = url.includes("/monitors")
      ? {
          data: [
            {
              id: "1",
              attributes: {
                url: "https://api.example.com",
                pronounceable_name: "Check api",
                monitor_type: "keyword",
              },
            },
            { id: "9", attributes: { url: "https://old.example.com" } },
          ],
          pagination: { next: null },
        }
      : url.includes("/heartbeats")
        ? { data: [], pagination: { next: null } }
        : url.includes("/organizations/")
          ? [{ slug: "academorix-api" }]
          : [];
    return { ok: true, text: async () => JSON.stringify(body), headers: { get: () => null } };
  };
  const env = {
    BETTERSTACK_API_TOKEN: "fake-bs-token",
    SENTRY_AUTH_TOKEN: "fake-sentry-token",
    SENTRY_ORG: "fake-org",
  };
  const r = await reconcile({ root, env, fetchImpl });
  assert.ok(methods.length > 0 && methods.every((m) => m === "GET"));
  assert.equal(r.betterStack.monitors.find((m) => m.env === "production").state, "changed");
  assert.equal(r.betterStack.monitors.find((m) => m.env === "staging").state, "missing");
  assert.deepEqual(
    r.betterStack.unmanaged.monitors.map((m) => m.id),
    ["9"],
  );
  assert.equal(r.sentry.projects[0].state, "no alert rule");
  assert.doesNotMatch(JSON.stringify(r), /fake-bs-token|fake-sentry-token/);
  const none = await reconcile({ root, env: {}, fetchImpl });
  assert.match(none.betterStack.error, /BETTERSTACK_API_TOKEN is not set/);
  assert.match(none.sentry.error, /not both set/);
});

test("apply only creates and updates, in the keep order, and never deletes", () => {
  const { plan } = buildMonitoring(
    [
      unit("api", {
        health: [health("api"), health("web")],
        heartbeats: [{ cron: "api-relay", secret: "HeartbeatApiRelay", period: 60, grace: 60 }],
      }),
    ],
    { crons: { api: ["api-relay"] } },
  );
  const live = {
    monitors: [{ id: "7", attributes: { url: "https://gone.example.com" } }],
    heartbeats: [],
  };
  const steps = applySteps(plan, diffBetterStack(plan, live, ["production"]), "production");
  assert.deepEqual(
    steps
      .filter((s) => s.kind !== "note")
      .map((s) => s.kind)
      .sort(),
    ["create-heartbeat", "create-monitor", "create-monitor"],
  );
  assert.ok(steps.every((s) => !/delete/i.test(s.kind)));
  assert.match(
    steps.find((s) => s.kind === "create-heartbeat").note,
    /secret HeartbeatApiRelay through the owner's Infisical sync/,
  );
  assert.deepEqual(monitorAttributes(plan.environments.production.monitors[0]).call, true);
});

test("the real tree: the committed plan is current, every cron is accounted for, and it says what betterstack.json says", () => {
  const gen = runGenMonitoring({ root: repo, check: true });
  assert.equal(gen.ok, true, gen.lines.join("\n"));
  const errs = monitoringFindings(loadUnits(repo), { root: repo }).filter(
    (f) => f.level === "error",
  );
  assert.deepEqual(ids(errs), []);
  const plan = JSON.parse(readFileSync(join(repo, ".generated/monitoring/plan.json"), "utf8"));
  const cfg = JSON.parse(
    readFileSync(join(repo, "infra/platform/config/betterstack.json"), "utf8"),
  );
  const envOf = { prod: "production", staging: "staging" };
  for (const m of cfg.monitors) {
    const p = plan.environments[envOf[m.env]].monitors.find((x) => x.key === m.key);
    // Free plan limit 10 (ACA-3026): the staging twins are not declared, except the API's own.
    if (m.env === "staging" && m.key !== "api") {
      assert.equal(p, undefined, `staging/${m.key} is dropped while the plan is the free one`);
      continue;
    }
    assert.ok(p, `${m.env}/${m.key} is declared`);
    assert.equal(p.url, m.url);
    assert.equal(p.check, m.type);
    if (m.keyword) assert.equal(p.keyword, m.keyword);
    if (m.expectedStatusCodes) assert.deepEqual(p.expect, m.expectedStatusCodes);
  }
  const beats = plan.environments.production.heartbeats;
  for (const h of cfg.heartbeats) {
    const p = beats.find((x) => x.secret === h.secret);
    assert.ok(p, `${h.secret} is declared`);
    assert.equal(p.period, h.period);
    assert.equal(p.grace, h.grace);
  }
  const text = readFileSync(join(repo, ".generated/monitoring/plan.json"), "utf8");
  assert.doesNotMatch(text, /betterstack\.com\/api\/v\d+\/heartbeat\/|:\/\/[^/\s"@]+@/);
});

test("the real plan holds exactly 10 monitors (9 production + staging api) and every production one is in maintenance", () => {
  const plan = JSON.parse(readFileSync(join(repo, ".generated/monitoring/plan.json"), "utf8"));
  const prod = plan.environments.production.monitors;
  const stg = plan.environments.staging.monitors;
  assert.ok(prod.length + stg.length <= 10, "the Better Stack free plan allows 10 monitors");
  assert.equal(prod.length, 9);
  assert.deepEqual(
    stg.map((m) => m.key),
    ["api"],
  );
  assert.equal(plan.productionState, "maintenance");
  assert.ok(prod.every((m) => m.state === "maintenance"));
  assert.ok(stg.every((m) => m.state === "active"));
  const manifest = JSON.parse(
    readFileSync(join(repo, ".generated/monitoring/manifest.json"), "utf8"),
  );
  assert.equal(manifest.betterStackFreePlan.over, 0);
  assert.equal(manifest.betterStackFreePlan.monitors, 10);
});

test("apply creates a production monitor paused and a staging one active; the state is the plan's constant", () => {
  assert.equal(PRODUCTION_MONITOR_STATE, "maintenance");
  const { plan } = buildMonitoring([unit("api", { health: [health("api")] })]);
  const [prod] = plan.environments.production.monitors;
  const [stg] = plan.environments.staging.monitors;
  assert.equal(prod.state, "maintenance");
  assert.equal(stg.state, "active");
  assert.equal(monitorAttributes(prod).paused, true);
  assert.equal(monitorAttributes(stg).paused, false);
  const live = { monitors: [], heartbeats: [] };
  const steps = applySteps(plan, diffBetterStack(plan, live, ["production"]), "production");
  assert.equal(steps.find((s) => s.kind === "create-monitor").body.paused, true);
  // Step E3: the plan says active, the live monitor is paused, apply updates it to unpaused.
  const active = { ...prod, state: "active" };
  const liveMonitor = { id: "9", attributes: { ...monitorAttributes(prod) } };
  const e3 = applySteps(
    {
      ...plan,
      environments: { ...plan.environments, production: { monitors: [active], heartbeats: [] } },
    },
    diffBetterStack(
      {
        ...plan,
        environments: { ...plan.environments, production: { monitors: [active], heartbeats: [] } },
      },
      { monitors: [liveMonitor], heartbeats: [] },
      ["production"],
    ),
    "production",
  );
  assert.deepEqual(e3.find((s) => s.kind === "update-monitor").body, { paused: false });
});
