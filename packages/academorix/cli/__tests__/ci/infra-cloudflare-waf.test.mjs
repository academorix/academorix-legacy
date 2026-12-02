#!/usr/bin/env node
/* ACA-2981 wave f6: the WAF on Enterprise (infra/cloudflare/waf), the Cloudflare Managed Ruleset and the OWASP
   Core Ruleset on every Academorix zone and one webhook skip rule per zone, read from its config and built
   offline. Pins: every zone ships in `log` (HIGH: `block` goes on after 24 hours of logs, academorix.com through
   the production approval), every webhook path is a real public endpoint of the service it names, the skip opens
   nothing but those paths on the API hosts (never the staff `/webhooks/endpoints` API), the skip goes first in
   the custom rules phase and every other rule is kept, and no token is ever in a file. */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { loadConfig as loadEdgeGuard } from "../../../../../infra/cloudflare/edge-guard/edge-guard.mjs";
import {
  checkConfig,
  checkZonePlan,
  CLOUDFLARE_MANAGED,
  desiredRules,
  diffPhase,
  loadConfig,
  mergeFirst,
  OWASP_ANOMALY_RULE,
  OWASP_CORE,
  refPrefix,
  SKIP,
  webhookExpression,
} from "../../../../../infra/cloudflare/waf/waf.mjs";

const repo = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "..", "..");
const read = (p) => readFileSync(join(repo, p), "utf8");
const config = loadConfig();
const edgeGuard = loadEdgeGuard();
const clone = () => structuredClone(config);

test("the config is valid and every zone ships in log", () => {
  checkConfig(config, edgeGuard);
  assert.deepEqual(
    Object.fromEntries(Object.entries(config.zones).map(([name, z]) => [name, z.mode])),
    { "academorix.com": "log", "academorix.online": "log", "academorix.site": "log" },
    "ACA-2981: log first; block after 24 h of logs, academorix.com through the production approval: change this test with it",
  );
  assert.deepEqual(config.owasp, { paranoiaLevel: 1, scoreThreshold: 40 });
});

test("every edge-guard environment is on its zone here", () => {
  for (const [env, e] of Object.entries(edgeGuard.environments))
    assert.ok(config.zones[e.zone]?.environments.includes(env), `${env} on ${e.zone}`);
});

test("each webhook is a real public endpoint of the service it names", () => {
  const providers = new Set(config.webhooks.map((w) => w.provider));
  for (const p of [
    "stripe",
    "resend",
    "footbar",
    "twilio",
    "unifonic",
    "whatsapp",
    "telegram",
    "apple-messages",
  ])
    assert.ok(providers.has(p), `${p} is skipped`);
  for (const w of config.webhooks) {
    const src = read(w.endpoint);
    if (w.match === "exact") {
      for (const m of w.methods)
        assert.match(
          src,
          new RegExp(`method: "${m}",\\s*path: "${w.path.replaceAll("/", "\\/")}"[,\\s]`),
          `${w.provider}: ${m} ${w.path} in ${w.endpoint}`,
        );
    } else {
      // A prefix is the route up to its first parameter: Footbar's `:token`, the SMS `:provider/:tenantId`.
      const route = src.match(/path: "([^"]*:[^"]*)"/g)?.map((x) => x.slice(7, -1)) ?? [];
      const fixed = route.map((r) => r.slice(0, r.indexOf(":")));
      assert.ok(
        fixed.some((f) => w.path.startsWith(f)),
        `${w.provider}: ${w.path} is under a parameterised route of ${w.endpoint}`,
      );
    }
    assert.match(src, /auth: false/, `${w.endpoint} is public`);
  }
  // The SMS route's provider segment: exactly the two providers it accepts.
  assert.match(
    read("services/platform/notifications/src/modules/notifications/actions/webhooks.action.ts"),
    /path: "\/notifications\/webhooks\/sms\/:provider\/:tenantId"/,
  );
});

test("the skip opens only the webhook paths on the API hosts, never the staff webhooks API", () => {
  const expr = webhookExpression(config, "academorix.com", edgeGuard);
  assert.match(
    expr,
    /^http\.host in \{"staging\.api\.academorix\.com" "api\.academorix\.com"\} and \(/,
  );
  assert.ok(!expr.includes('"/webhooks/"'));
  assert.ok(!expr.includes('starts_with(http.request.uri.path, "/webhooks'));
  assert.ok(!expr.includes("contains"));
  assert.ok(!expr.includes("/webhooks/endpoints"));
  assert.equal(webhookExpression(config, "academorix.site", edgeGuard), null, "no API on .site");
  assert.ok(expr.length < 4096, "Cloudflare's expression limit");
  const bad = (edit) => {
    const c = clone();
    edit(c);
    return () => checkConfig(c, edgeGuard);
  };
  assert.throws(
    bad((c) => (c.webhooks[0] = { ...c.webhooks[0], path: "/webhooks/", match: "prefix" })),
    /three segments/,
  );
  assert.throws(
    bad((c) => (c.webhooks[0].path = '/x" or true')),
    /path/,
  );
  assert.throws(
    bad((c) => (c.webhooks[0].methods = ["DELETE"])),
    /method/,
  );
  assert.throws(
    bad((c) => (c.zones["academorix.com"].mode = "enforce")),
    /mode must be one of/,
  );
  assert.throws(
    bad((c) => (c.zones["academorix.site"].environments = ["prod"])),
    /zone academorix\.com/,
  );
  assert.throws(
    bad((c) => (c.owasp.scoreThreshold = 50)),
    /scoreThreshold/,
  );
});

test("log records only; block runs Cloudflare's defaults; off writes every rule disabled", () => {
  const log = desiredRules("academorix.com", config, edgeGuard);
  const [skip] = log.http_request_firewall_custom;
  assert.equal(skip.ref, `${refPrefix("com")}skip-webhooks`);
  assert.equal(skip.action, "skip");
  assert.deepEqual(skip.action_parameters, SKIP);
  assert.equal(skip.enabled, true, "the skip is proved during the 24 h of logs");
  const [managed, owasp] = log.http_request_firewall_managed;
  assert.equal(managed.action_parameters.id, CLOUDFLARE_MANAGED);
  assert.deepEqual(managed.action_parameters.overrides, { action: "log" });
  assert.equal(owasp.action_parameters.id, OWASP_CORE);
  assert.deepEqual(owasp.action_parameters.overrides.rules, [
    { id: OWASP_ANOMALY_RULE, action: "log", score_threshold: 40 },
  ]);
  assert.deepEqual(
    owasp.action_parameters.overrides.categories.map((c) => c.category),
    ["paranoia-level-2", "paranoia-level-3", "paranoia-level-4"],
  );
  const c = clone();
  c.zones["academorix.com"].mode = "block";
  const block = desiredRules("academorix.com", c, edgeGuard).http_request_firewall_managed;
  assert.ok(!("overrides" in block[0].action_parameters));
  assert.equal(block[1].action_parameters.overrides.rules[0].action, "block");
  c.zones["academorix.com"].mode = "off";
  const off = desiredRules("academorix.com", c, edgeGuard);
  for (const r of [...off.http_request_firewall_custom, ...off.http_request_firewall_managed])
    assert.equal(r.enabled, false, r.ref);
  assert.deepEqual(
    desiredRules("academorix.site", config, edgeGuard).http_request_firewall_custom,
    [],
  );
});

test("the skip goes first; every other rule is kept in order", () => {
  const prefix = refPrefix("com");
  const ours = desiredRules("academorix.com", config, edgeGuard).http_request_firewall_custom;
  const existing = [
    {
      id: "a",
      version: "3",
      ref: "academorix-api-waf-prod-methods",
      expression: "x",
      action: "block",
    },
    { id: "b", ref: "academorix-edge-guard--prod--bot-verified", expression: "y", action: "log" },
    { id: "c", ref: `${prefix}skip-webhooks`, ...ours[0] },
  ];
  const d = diffPhase("http_request_firewall_custom", existing, ours, prefix);
  assert.deepEqual([d.add, d.change, d.remove], [[], [], []]);
  assert.equal(d.moveFirst, true);
  assert.equal(d.othersKept, 2);
  const next = mergeFirst(existing, ours, prefix);
  assert.deepEqual(
    next.map((r) => r.ref),
    [ours[0].ref, "academorix-api-waf-prod-methods", "academorix-edge-guard--prod--bot-verified"],
  );
  assert.ok(!("version" in next[1]));
  assert.equal(diffPhase("http_request_firewall_custom", next, ours, prefix).moveFirst, false);
});

test("only an Enterprise zone is written, and no token is in a file", () => {
  assert.throws(
    () => checkZonePlan({ name: "academorix.site", plan: { legacy_id: "free" } }),
    /Enterprise/,
  );
  checkZonePlan({ name: "academorix.site", plan: { legacy_id: "enterprise" } });
  const src = read("infra/cloudflare/waf/waf.mjs");
  assert.match(src, /process\.env\.CLOUDFLARE_API_TOKEN/);
  assert.doesNotMatch(src, /(say|console\.error)\([^)]*token\b/);
  for (const f of ["waf.mjs", "waf.json"])
    assert.doesNotMatch(
      read(`infra/cloudflare/waf/${f}`),
      /[A-Za-z0-9_-]{40}/,
      `${f} holds no token`,
    );
  const readme = read("infra/cloudflare/README.md");
  assert.match(readme, /## Wave f6: WAF on Enterprise/);
  assert.match(readme, /`zones\.<zone>\.mode`/);
});
