#!/usr/bin/env node
/* ACA-2952 wave f2: the edge guard (infra/cloudflare/edge-guard), Cloudflare rate limits and bot rules on the
   auth and public AI paths, read from its config and built offline. Pins: production ships OFF (HIGH: it goes
   on only through the production approval), every rule carries the environment's ref so the zone's other
   rules (the row 7.7 API WAF, the dashboard's) are kept, the hosts are the apps' real hosts, the guarded paths
   are real routes and cover the server's own per-address limits, and no token is ever in a file. */
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import {
  checkConfig,
  checkZonePlan,
  covers,
  desiredRules,
  diffRules,
  loadConfig,
  RATE_LIMITED_BODY,
  refPrefix,
} from "../../../../../infra/cloudflare/edge-guard/edge-guard.mjs";
import {
  mergeRules,
  refPrefix as apiWafPrefix,
} from "../../src/core/scripts/api/api-waf.script.mjs";

const repo = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "..", "..");
const read = (p) => readFileSync(join(repo, p), "utf8");
const config = loadConfig();
const clone = () => structuredClone(config);
const withMode = (mode) => {
  const c = clone();
  for (const env of Object.keys(c.modes)) c.modes[env] = mode;
  return c;
};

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
const block = (json, env) => (WRANGLER_ENV[env] ? json.env?.[WRANGLER_ENV[env]] : json);
const routeHosts = (json, env) =>
  (block(json, env)?.routes ?? [])
    .map((r) => (typeof r === "string" ? r : r.pattern).replace(/\/.*$/, ""))
    .filter((h) => !h.includes("*"));

test("the config is valid and production ships off", () => {
  checkConfig(config);
  assert.equal(
    config.modes.prod,
    "off",
    "production goes to log / enforce only through the production approval: change this test with it",
  );
  assert.equal(config.botScore.enabled, false, "bot score needs Bot Management on the zone first");
});

test("every rule carries its environment's ref, and staging's prefix never matches staging-aws", () => {
  for (const env of Object.keys(config.environments)) {
    for (const rules of Object.values(desiredRules(env, config)))
      for (const r of rules) assert.ok(r.ref.startsWith(refPrefix(env)), r.ref);
  }
  assert.ok(!refPrefix("staging-aws").startsWith(refPrefix("staging")));
  for (const env of Object.keys(config.environments))
    assert.ok(
      !refPrefix(env).startsWith(apiWafPrefix(env)) &&
        !apiWafPrefix(env).startsWith(refPrefix(env)),
    );
});

test("the hosts are the apps' own: API origin, landing and Help Centre routes", () => {
  const consoleCfg = wrangler("console");
  const web = wrangler("web");
  const docs = wrangler("docs");
  for (const [env, e] of Object.entries(config.environments)) {
    const apiOrigin = block(consoleCfg, env)?.vars?.API_ORIGIN;
    assert.deepEqual(e.api, [new URL(apiOrigin).host], `${env}: API host = console API_ORIGIN`);
    assert.deepEqual(
      [...e.landing].sort(),
      [...new Set(routeHosts(web, env))].sort(),
      `${env}: landing`,
    );
    assert.deepEqual(
      [...e.help].sort(),
      [...new Set(routeHosts(docs, env))].sort(),
      `${env}: help`,
    );
  }
});

test("the guarded paths are real routes and cover the server's per-address limits", () => {
  const groups = Object.values(config.groups);
  const apiPaths = groups.filter((g) => g.on === "api").flatMap((g) => g.paths);
  // Better Auth is mounted at /auth (services/id/identity/src/modules/identity/actions/api.action.ts); its per-address rules name the routes.
  assert.match(
    read("services/id/identity/src/modules/identity/actions/api.action.ts"),
    /path: "\/auth\/\*path"/,
  );
  const limits = read(
    "services/id/identity/src/modules/identity/services/auth-rate-limit.service.ts",
  );
  const table = limits.match(/AUTH_EMAIL_LIMITS[^=]*=\s*\{([\s\S]*?)\n\};/)[1];
  for (const [, route] of table.matchAll(/^\s*"(\/[a-z/-]+)":/gm))
    assert.ok(apiPaths.includes(`/auth${route}`), `a group guards /auth${route}`);
  // Every non-/auth path is an exposed Encore endpoint of identity or tenancy (academy sign-up).
  // the services' non-test TypeScript at any depth (Window B keeps endpoints under src/modules/<module>/)
  const tsBelow = (dir) =>
    readdirSync(join(repo, dir), { withFileTypes: true }).flatMap((e) =>
      e.isDirectory()
        ? e.name === "node_modules" || e.name === "__tests__"
          ? []
          : tsBelow(`${dir}/${e.name}`)
        : e.name.endsWith(".ts") && !e.name.endsWith(".test.ts")
          ? [`${dir}/${e.name}`]
          : [],
    );
  const sources = ["services/id/identity", "services/platform/tenancy"]
    .flatMap((dir) => tsBelow(dir).map((f) => read(f)))
    .join("\n");
  for (const p of apiPaths.filter((x) => !x.startsWith("/auth/")))
    assert.ok(sources.includes(`path: "${p}"`), `${p} is an endpoint`);
  // The public AI paths are the visitor-facing proxies, where the client address is the visitor's.
  const landing = groups.find((g) => g.on === "landing");
  const help = groups.find((g) => g.on === "help");
  assert.deepEqual(landing.paths, ["/api/help"]);
  assert.ok(existsSync(join(repo, "apps/academorix/landing/src/app/api/help/route.ts")));
  assert.deepEqual(help.paths, ["/api/assistant"]);
  assert.match(
    read("apps/academorix/docs/src/functions/assistant.mjs"),
    /ASSISTANT_ROUTE = "\/api\/assistant"/,
  );
});

test("off writes every rule disabled; log only records; enforce refuses with our JSON", () => {
  const off = desiredRules("prod", withMode("off"));
  for (const r of [...off.http_ratelimit, ...off.http_request_firewall_custom]) {
    assert.equal(r.enabled, false, r.ref);
    assert.equal(r.action, "block");
  }
  const log = desiredRules("prod", withMode("log"));
  for (const r of [...log.http_ratelimit, ...log.http_request_firewall_custom]) {
    assert.equal(r.action, "log", r.ref);
    assert.equal(r.enabled, true);
    assert.ok(!("action_parameters" in r));
  }
  const on = desiredRules("prod", withMode("enforce"));
  for (const r of on.http_ratelimit) {
    assert.equal(r.enabled, true);
    assert.equal(r.action_parameters.response.status_code, 429);
    assert.equal(r.action_parameters.response.content, RATE_LIMITED_BODY);
    assert.deepEqual(r.ratelimit.characteristics, ["cf.colo.id", "ip.src"]);
  }
  for (const r of on.http_request_firewall_custom)
    assert.equal(r.action_parameters.response.status_code, 403);
  assert.equal(JSON.parse(RATE_LIMITED_BODY).code, "resource_exhausted");
});

test("one rate limit per group, POST only, on the group's hosts, with and without a trailing slash", () => {
  const rules = desiredRules("prod", config).http_ratelimit;
  assert.equal(rules.length, Object.keys(config.groups).length);
  const signIn = rules.find((r) => r.ref.endsWith("rl-sign-in"));
  assert.match(
    signIn.expression,
    /^http\.request\.method eq "POST" and http\.host in \{"api\.academorix\.com"\}/,
  );
  assert.ok(signIn.expression.includes('"/auth/sign-in/email" "/auth/sign-in/email/"'));
  const ai = rules.find((r) => r.ref.endsWith("rl-public-ai-landing"));
  assert.ok(
    ai.expression.includes(
      'http.host in {"academorix.com" "www.academorix.com" "apps.academorix.com"}',
    ),
  );
});

test("bot rules: verified bots and no User-Agent always; the bot score only with Bot Management", () => {
  const plain = desiredRules("prod", config).http_request_firewall_custom;
  assert.deepEqual(
    plain.map((r) => r.ref.slice(refPrefix("prod").length)),
    ["bot-verified", "bot-no-user-agent"],
  );
  assert.ok(plain.every((r) => !r.expression.includes("cf.bot_management")));
  const c = clone();
  c.botScore = { enabled: true, below: 2 };
  const scored = desiredRules("prod", c).http_request_firewall_custom;
  const score = scored.find((r) => r.ref.endsWith("bot-score"));
  assert.match(score.expression, /not cf\.client\.bot and cf\.bot_management\.score lt 2$/);
});

test("a configuration Cloudflare would refuse is refused before any call", () => {
  const bad = (edit) => {
    const c = clone();
    edit(c);
    return () => checkConfig(c);
  };
  assert.throws(
    bad((c) => (c.groups["sign-in"].period = 45)),
    /period/,
  );
  assert.throws(
    bad((c) => (c.groups["sign-in"].blockFor = 7)),
    /blockFor/,
  );
  assert.throws(
    bad((c) => (c.groups["sign-in"].paths = ["/auth/sign-in/"])),
    /trailing slash/,
  );
  assert.throws(
    bad((c) => (c.groups["sign-in"].paths = ['/x" or true'])),
    /path/,
  );
  assert.throws(
    bad((c) => (c.environments.prod.api = ["api.example.com"])),
    /zone/,
  );
  assert.throws(
    bad((c) => (c.modes.prod = "on")),
    /modes\.prod/,
  );
  assert.throws(
    bad((c) => (c.botScore.below = 1)),
    /botScore/,
  );
  assert.throws(() => desiredRules("dev", config), /environment/);
});

test("diff and merge touch only our rules: the API WAF and dashboard rules are kept, in order", () => {
  const prefix = refPrefix("prod");
  const ours = desiredRules("prod", config).http_ratelimit;
  const existing = [
    {
      id: "a",
      version: "2",
      ref: `${apiWafPrefix("prod")}per-ip`,
      expression: "x",
      action: "block",
    },
    { id: "b", ref: "dashboard-rule", expression: "y", action: "block" },
    {
      id: "c",
      ref: `${prefix}rl-sign-in`,
      ...ours[0],
      version: "4",
      ratelimit: { ...ours[0].ratelimit, requests_to_origin: false },
    },
    { id: "d", ref: `${prefix}rl-gone`, expression: "z", action: "block" },
    { id: "e", ref: `${refPrefix("staging")}rl-sign-in`, expression: "s", action: "block" },
  ];
  const d = diffRules(existing, ours, prefix);
  assert.deepEqual(d.change, []);
  assert.deepEqual(d.remove, [`${prefix}rl-gone`]);
  assert.equal(d.add.length, ours.length - 1);
  assert.equal(d.othersKept, 3);
  const next = mergeRules(existing, ours, prefix);
  assert.deepEqual(
    next.slice(0, 3).map((r) => r.id),
    ["a", "b", "e"],
  );
  assert.equal(next.length, 3 + ours.length);
  assert.ok(covers({ a: 1, b: { c: 2, d: 3 } }, { b: { c: 2 } }));
  assert.ok(!covers({ a: [1, 2] }, { a: [1] }));
});

test("only an Enterprise zone is written", () => {
  assert.throws(
    () => checkZonePlan({ name: "academorix.com", plan: { legacy_id: "pro" } }),
    /Enterprise/,
  );
  assert.throws(() => checkZonePlan({ name: "academorix.com" }), /Enterprise/);
  checkZonePlan({ name: "academorix.com", plan: { legacy_id: "enterprise" } });
});

test("the token comes from the environment only and the README names the f2 token", () => {
  const src = read("infra/cloudflare/edge-guard/edge-guard.mjs");
  assert.match(src, /process\.env\.CLOUDFLARE_API_TOKEN/);
  assert.doesNotMatch(src, /(say|console\.error)\([^)]*token\b/);
  const readme = read("infra/cloudflare/README.md");
  assert.match(readme, /Zone > Zone WAF > Edit/);
  assert.match(readme, /edge-guard\.json/);
  assert.match(
    readme,
    /Both zones are on the Free plan \(CTO, 1 Dec 2026\), so f2 waits for Enterprise/,
  );
  for (const f of ["edge-guard.mjs", "edge-guard.json"])
    assert.doesNotMatch(
      read(`infra/cloudflare/edge-guard/${f}`),
      /[A-Za-z0-9_-]{40}/,
      `${f} holds no token`,
    );
});
