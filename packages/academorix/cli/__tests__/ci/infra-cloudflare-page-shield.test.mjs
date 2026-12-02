#!/usr/bin/env node
/* ACA-2952 wave f4: Page Shield (infra/cloudflare/page-shield), Cloudflare client-side security on the public
   sites: script monitoring per zone and the "new script" alerts. Pins: the zone that carries production
   (academorix.com) is `off` and academorix.online is `monitor`, the CTO's decision of 1 Dec 2026 after the
   privacy review (turning academorix.com on again is a reviewed change), the alerts are on since the zones moved
   to Enterprise (ACA-2981, 2 Dec 2026; the advanced ones stay off), reports go
   to Cloudflare's endpoint and connection URLs are kept as hosts only, every landing, Help Centre and console
   host is on a configured zone, only our own notification policies are ever written, the plan makes no network
   call, each job needs its own --part (one token per job) and the token is never printed. */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import {
  ALERT_PREFIX,
  ALERT_TYPES,
  alertMatches,
  checkConfig,
  desiredAlerts,
  desiredSettings,
  diffAlerts,
  loadConfig,
  parseArgs,
  run,
  settingsMatch,
} from "../../../../../infra/cloudflare/page-shield/page-shield.mjs";

const repo = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "..", "..");
const read = (p) => readFileSync(join(repo, p), "utf8");
const config = loadConfig();
const clone = () => structuredClone(config);
const ACCOUNT = "0123456789abcdef0123456789abcdef";
const TOKEN = "test-token-not-real-0000";

/** Window B's home of each app a check names by its development name (apps/<name> on development). */
const APP_DIR = {
  console: "apps/academorix/console",
  web: "apps/academorix/landing",
  docs: "apps/academorix/docs",
  operator: "apps/academorix/ops",
  oversight: "apps/oversight/oversight",
  sites: "apps/sites/sites",
};
const appDir = (app) => APP_DIR[app] ?? `apps/${app}`;

/** A wrangler.jsonc as JSON (comments and trailing commas dropped). */
function wrangler(app) {
  return JSON.parse(
    read(`${appDir(app)}/wrangler.jsonc`)
      .replace(/^\s*\/\/.*$/gm, "")
      .replace(/([^:"'])\/\/.*$/gm, "$1")
      .replace(/,(\s*[}\]])/g, "$1"),
  );
}
const WRANGLER_ENV = { prod: "", staging: "staging", "staging-aws": "staging-aws" };
const routeHosts = (json, env) =>
  ((WRANGLER_ENV[env] ? json.env?.[WRANGLER_ENV[env]] : json)?.routes ?? [])
    .map((r) => (typeof r === "string" ? r : r.pattern).replace(/\/.*$/, ""))
    .filter((h) => !h.includes("*"));

/** A fetch stub that records each call and answers from `routes` (method + path prefix). */
function stubFetch(routes) {
  const calls = [];
  const fetch = async (url, init = {}) => {
    const method = init.method ?? "GET";
    const path = url.replace("https://api.cloudflare.com/client/v4", "");
    calls.push({ method, path, body: init.body ? JSON.parse(init.body) : undefined, init });
    const hit = routes.find(([m, p]) => m === method && path.startsWith(p));
    if (!hit) return { ok: false, status: 404, json: async () => ({ success: false, errors: [] }) };
    return { ok: true, status: 200, json: async () => ({ success: true, result: hit[2] }) };
  };
  return { fetch, calls };
}

test("the config is valid and matches the CTO's decision: academorix.com off, academorix.online monitor, alerts on", () => {
  checkConfig(config);
  const prodZones = Object.entries(config.zones).filter(([, z]) => z.environments.includes("prod"));
  assert.equal(prodZones.length, 1);
  for (const [name, z] of prodZones)
    assert.equal(
      z.mode,
      "off",
      `${name} carries production and is off since the CTO's decision of 1 Dec 2026 (the DPIA addendum): turning it on is a reviewed change (README). Change this test with it.`,
    );
  assert.deepEqual(
    Object.fromEntries(Object.entries(config.zones).map(([name, z]) => [name, z.mode])),
    { "academorix.online": "monitor", "academorix.com": "off" },
    "academorix.online is the test bed (fake data); academorix.com is off",
  );
  const settings = desiredSettings(config);
  assert.equal(settings["academorix.online"].enabled, true);
  assert.equal(settings["academorix.com"].enabled, false);
  assert.equal(
    config.alerts.mode,
    "on",
    "the zones are on Enterprise (ACA-2981): the new-script alerts are on (README)",
  );
  assert.equal(
    config.alerts.advanced,
    false,
    "the advanced alerts need Client-Side Security Advanced",
  );
  assert.match(config.$applied, /1 Dec 2026/);
  assert.match(config.$applied, /Free plan/);
  assert.match(config.$applied, /ACA-2981 \(2 Dec 2026\): the three zones are on Enterprise/);
  assert.match(config.$applied, /OFF on academorix\.com/);
  assert.match(config.$applied, /dpia-cloudflare-turnstile-page-shield-addendum-2026-12-01\.md/);
});

test("off writes the setting disabled (the rollback); the privacy settings stay with it", () => {
  const off = clone();
  for (const z of Object.values(off.zones)) z.mode = "off";
  for (const s of Object.values(desiredSettings(off))) {
    assert.equal(s.enabled, false);
    assert.equal(s.use_cloudflare_reporting_endpoint, true);
    assert.equal(s.use_connection_url_path, false);
  }
});

test("reports go to Cloudflare's endpoint and connections are kept as hosts only", () => {
  for (const s of Object.values(desiredSettings(config))) {
    assert.equal(s.use_cloudflare_reporting_endpoint, true);
    assert.equal(s.use_connection_url_path, false);
  }
  const withPath = clone();
  withPath.settings.useConnectionUrlPath = true;
  assert.throws(() => checkConfig(withPath), /hosts only/);
  const ownEndpoint = clone();
  ownEndpoint.settings.useCloudflareReportingEndpoint = false;
  assert.throws(() => checkConfig(ownEndpoint), /useCloudflareReportingEndpoint/);
});

test("a person's address, an unknown mode or a bad zone is refused", () => {
  const person = clone();
  person.alerts.email = ["someone@gmail.com"];
  assert.throws(() => checkConfig(person), /role mailboxes/);
  const mode = clone();
  mode.zones["academorix.com"].mode = "enforce";
  assert.throws(() => checkConfig(mode), /mode must be one of/);
  const zone = clone();
  zone.zones["https://academorix.com"] = { mode: "off", environments: ["prod"] };
  assert.throws(() => checkConfig(zone), /bare lower-case/);
  const empty = clone();
  empty.alerts.email = [];
  assert.throws(() => checkConfig(empty), /no mailbox/);
});

test("every landing, Help Centre and console host is on a configured zone that names its environment", () => {
  const apps = ["web", "docs", "console"].map((a) => [a, wrangler(a)]);
  for (const env of Object.keys(WRANGLER_ENV)) {
    for (const [app, json] of apps) {
      const hosts = routeHosts(json, env);
      assert.ok(hosts.length > 0, `${app} ${env}: has hosts`);
      for (const h of hosts) {
        const zone = Object.keys(config.zones).find((z) => h === z || h.endsWith(`.${z}`));
        assert.ok(zone, `${app} ${env}: ${h} is on a configured zone`);
        assert.ok(config.zones[zone].environments.includes(env), `${zone} names ${env}`);
      }
    }
  }
});

test("the alerts: one policy per type, our prefix, disabled while off, advanced only when asked", () => {
  const quiet = clone();
  quiet.alerts.mode = "off";
  const off = desiredAlerts(quiet);
  assert.deepEqual(
    off.map((p) => p.alert_type),
    ALERT_TYPES.business,
  );
  for (const p of off) {
    assert.ok(p.name.startsWith(ALERT_PREFIX), p.name);
    assert.equal(p.enabled, false);
    assert.deepEqual(p.mechanisms, { email: [{ id: "security@academorix.com" }] });
    assert.deepEqual(p.filters, {});
  }
  assert.ok(off.some((p) => p.alert_type === "scriptmonitor_alert_new_resources"));
  assert.ok(off.some((p) => p.alert_type === "scriptmonitor_alert_new_hosts"));
  const shipped = desiredAlerts(config);
  assert.deepEqual(
    shipped.map((p) => [p.alert_type, p.enabled]),
    ALERT_TYPES.business.map((t) => [t, true]),
    "shipped: the business alerts on, the advanced ones not written",
  );
  const on = clone();
  on.alerts.mode = "on";
  on.alerts.advanced = true;
  const all = desiredAlerts(on);
  assert.equal(all.length, ALERT_TYPES.business.length + ALERT_TYPES.advanced.length);
  assert.ok(all.every((p) => p.enabled));
  assert.equal(new Set(all.map((p) => p.name)).size, all.length, "names are unique");
});

test("the alert diff writes only our policies and keeps every other one", () => {
  const ours = desiredAlerts(config);
  const others = [
    { id: "o1", name: "billing usage", alert_type: "billing_usage_alert" },
    { id: "o2", name: "page-shield by hand", alert_type: "scriptmonitor_alert_new_resources" },
  ];
  const stale = { id: "s1", name: `${ALERT_PREFIX}old`, alert_type: "x", enabled: true };
  const same = { ...ours[0], id: "a1" };
  const drifted = { ...ours[1], id: "a2", enabled: !ours[1].enabled };
  const d = diffAlerts([...others, stale, same, drifted], ours);
  assert.deepEqual(
    d.add.map((p) => p.name),
    ours.slice(2).map((p) => p.name),
  );
  assert.deepEqual(
    d.change.map((p) => [p.id, p.name]),
    [["a2", ours[1].name]],
  );
  assert.deepEqual(
    d.remove.map((p) => p.id),
    ["s1"],
  );
  assert.equal(d.othersKept, 2);
  assert.ok(alertMatches(same, ours[0]));
  assert.ok(
    !alertMatches({ ...same, mechanisms: { email: [{ id: "x@academorix.com" }] } }, ours[0]),
  );
  assert.ok(!alertMatches({ ...same, filters: { zones: ["z"] } }, ours[0]));
});

test("settingsMatch: a zone with no setting yet, or another value, is a change", () => {
  const wanted = desiredSettings(config)["academorix.com"];
  assert.ok(!settingsMatch(null, wanted));
  assert.ok(settingsMatch({ ...wanted, id: "x" }, wanted));
  assert.ok(!settingsMatch({ ...wanted, use_connection_url_path: true }, wanted));
});

test("--diff and --apply need exactly one part (one token per job)", () => {
  assert.deepEqual(parseArgs([]), { diff: false, apply: false, part: null });
  assert.throws(() => parseArgs(["--apply"]), /--part zone or --part alerts/);
  assert.throws(() => parseArgs(["--diff"]), /--part/);
  assert.throws(() => parseArgs(["--apply", "--part", "dns"]), /--part must be one of/);
  assert.throws(() => parseArgs(["--force"]), /unknown argument/);
  assert.deepEqual(parseArgs(["--diff", "--part", "zone"]), {
    diff: true,
    apply: false,
    part: "zone",
  });
});

test("the plan makes no network call and needs no token", async () => {
  const out = [];
  await run([], {
    env: {},
    say: (l) => out.push(l),
    fetch: () => {
      throw new Error("no network in the plan");
    },
  });
  const text = out.join("\n");
  assert.match(text, /Dry run/);
  assert.match(text, /academorix\.com off/);
  assert.match(text, /academorix\.online monitor/);
  assert.match(text, /alerts on/);
});

test("--apply --part zone writes only the Page Shield setting of our zones, and never prints the token", async () => {
  // academorix.com off as the CTO set it (unchanged); academorix.online drifted off in the dashboard.
  const { fetch, calls } = stubFetch([
    ["GET", "/zones?name=academorix.online", [{ id: "zone-online", name: "academorix.online" }]],
    ["GET", "/zones?name=academorix.com", [{ id: "zone-com", name: "academorix.com" }]],
    ["GET", "/zones/zone-online/page_shield", { enabled: false }],
    [
      "GET",
      "/zones/zone-com/page_shield",
      { enabled: false, use_cloudflare_reporting_endpoint: true, use_connection_url_path: false },
    ],
    ["PUT", "/zones/zone-online/page_shield", {}],
  ]);
  const out = [];
  await run(["--apply", "--part", "zone"], {
    env: { CLOUDFLARE_API_TOKEN: TOKEN },
    fetch,
    say: (l) => out.push(l),
  });
  assert.ok(out.includes("academorix.com: unchanged (enabled false)"), out.join("\n"));
  const writes = calls.filter((c) => c.method !== "GET");
  assert.deepEqual(
    writes.map((c) => `${c.method} ${c.path}`),
    ["PUT /zones/zone-online/page_shield"],
  );
  assert.deepEqual(writes[0].body, {
    enabled: true,
    use_cloudflare_reporting_endpoint: true,
    use_connection_url_path: false,
  });
  assert.ok(
    calls.every((c) => !c.path.includes("alerting")),
    "the zone job never touches alerts",
  );
  assert.ok(calls.every((c) => c.init.headers.authorization === `Bearer ${TOKEN}`));
  assert.ok(!out.join("\n").includes(TOKEN));
});

test("--apply --part alerts writes only our policies and refuses a missing account id", async () => {
  const { fetch, calls } = stubFetch([
    [
      "GET",
      `/accounts/${ACCOUNT}/alerting/v3/policies`,
      [{ id: "o1", name: "someone else's", alert_type: "billing_usage_alert" }],
    ],
    ["POST", `/accounts/${ACCOUNT}/alerting/v3/policies`, { id: "new" }],
  ]);
  const out = [];
  await run(["--apply", "--part", "alerts"], {
    env: { CLOUDFLARE_API_TOKEN: TOKEN, CLOUDFLARE_ACCOUNT_ID: ACCOUNT },
    fetch,
    say: (l) => out.push(l),
  });
  const writes = calls.filter((c) => c.method !== "GET");
  assert.equal(writes.length, ALERT_TYPES.business.length);
  assert.ok(writes.every((c) => c.method === "POST" && c.body.name.startsWith(ALERT_PREFIX)));
  assert.ok(
    calls.every((c) => !c.path.startsWith("/zones")),
    "the alerts job never touches a zone",
  );
  assert.ok(!out.join("\n").includes(TOKEN));
  await assert.rejects(
    run(["--diff", "--part", "alerts"], { env: { CLOUDFLARE_API_TOKEN: TOKEN }, fetch }),
    /CLOUDFLARE_ACCOUNT_ID/,
  );
  await assert.rejects(run(["--diff", "--part", "zone"], { env: {}, fetch }), /not set/);
});

test("the README names the wave, its two tokens, the privacy step, the zone states and the Enterprise alerts", () => {
  const readme = read("infra/cloudflare/README.md");
  assert.match(readme, /\| f4 \| `page-shield\/`/);
  assert.match(readme, /Zone > Page Shield > Edit/);
  assert.match(readme, /Account > Notifications > Edit/);
  assert.match(readme, /## Wave f4: Page Shield/);
  assert.match(readme, /processor register/);
  assert.match(
    readme,
    /`off` on `academorix\.com`, `monitor` on `academorix\.online` \(CTO, 1 Dec 2026\)/,
  );
  assert.match(readme, /Alerts are on: the zones are on Enterprise \(ACA-2981, 2 Dec 2026\)/);
  assert.match(readme, /dpia-cloudflare-turnstile-page-shield-addendum-2026-12-01\.md/);
  assert.doesNotMatch(
    readme,
    /cookie names and attributes/,
    "cookie monitoring is not on the Free plan",
  );
});
