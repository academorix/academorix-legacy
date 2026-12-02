import assert from "node:assert/strict";
import { test } from "node:test";
import {
  CLOUDFLARE_MANAGED,
  desiredRules,
  mergeRules,
  refPrefix,
} from "../../src/core/scripts/api/api-waf.script.mjs";

test("every rule is scoped to the environment's API host and carries our ref", () => {
  for (const env of ["staging", "prod"]) {
    const host = env === "prod" ? "api.academorix.com" : "staging.api.academorix.com";
    for (const rules of Object.values(desiredRules(env, "pro"))) {
      for (const r of rules) {
        assert.ok(r.expression.includes(`http.host eq "${host}"`), r.ref);
        assert.ok(r.ref.startsWith(refPrefix(env)), r.ref);
      }
    }
  }
});

test("free plan stays within Free limits and runs no managed ruleset", () => {
  const free = desiredRules("prod", "free");
  assert.equal(free.http_ratelimit.length, 1);
  assert.equal(free.http_ratelimit[0].ratelimit.period, 10);
  assert.equal(free.http_ratelimit[0].ratelimit.mitigation_timeout, 10);
  assert.deepEqual(free.http_request_firewall_managed, []);
});

test("webhooks skip the rate limit and the managed rules before they execute", () => {
  const pro = desiredRules("prod", "pro");
  assert.match(
    pro.http_ratelimit[0].expression,
    /not http\.request\.uri\.path contains "\/webhook"/,
  );
  const [skip, managed] = pro.http_request_firewall_managed;
  assert.equal(skip.action, "skip");
  assert.equal(managed.action_parameters.id, CLOUDFLARE_MANAGED);
});

test("merge replaces only our rules and keeps the others in order", () => {
  const prefix = refPrefix("prod");
  const existing = [
    { id: "1", version: "3", ref: "landing-bots", expression: "a", action: "block" },
    { id: "2", ref: `${prefix}methods`, expression: "old", action: "block" },
    { id: "3", ref: refPrefix("staging") + "methods", expression: "s", action: "block" },
  ];
  const ours = [{ ref: `${prefix}methods`, expression: "new", action: "block" }];
  const next = mergeRules(existing, ours, prefix);
  assert.deepEqual(
    next.map((r) => r.expression),
    ["a", "s", "new"],
  );
  assert.equal(next[0].id, "1");
  assert.ok(next.every((r) => !("version" in r)));
});

test("unknown environment or plan is refused", () => {
  assert.throws(() => desiredRules("dev"));
  assert.throws(() => desiredRules("prod", "enterprise"));
});
