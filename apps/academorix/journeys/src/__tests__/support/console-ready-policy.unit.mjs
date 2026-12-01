// Unit tests for the setups' console-readiness rules (ACA-2236). No backend, no browser:
// `pnpm --filter @academorix/journeys test:unit` (node --test; Node strips the .ts types).
import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  LOAD_WAIT_MS,
  READY_BUDGET_MS,
  SETUP_TIMEOUT_MS,
  isSummaryUrl,
  judgeLoad,
  nextWaitMs,
  readinessError,
} from "./console-ready-policy.ts";

describe("judgeLoad", () => {
  it("is ready on any 2xx summary answer", () => {
    for (const status of [200, 204]) assert.equal(judgeLoad({ kind: "answered", status }), "ready");
  });

  it("retries a load that got no answer in time, or an overloaded backend", () => {
    assert.equal(judgeLoad({ kind: "no-answer" }), "retry");
    for (const status of [500, 502, 503, 504, 429, 408])
      assert.equal(judgeLoad({ kind: "answered", status }), "retry", String(status));
  });

  it("fails at once on an answer a reload cannot fix", () => {
    for (const status of [400, 401, 403, 404, 409, 302])
      assert.equal(judgeLoad({ kind: "answered", status }), "fail", String(status));
  });
});

describe("nextWaitMs", () => {
  it("gives a load the full per-load wait while the budget allows", () => {
    assert.equal(nextWaitMs(1_000_000, 0), LOAD_WAIT_MS);
  });

  it("cuts the last load to what is left, and never goes below zero", () => {
    assert.equal(nextWaitMs(10_000, 4_000), 6_000);
    assert.equal(nextWaitMs(10_000, 10_000), 0);
    assert.equal(nextWaitMs(10_000, 12_000), 0);
  });
});

describe("budgets", () => {
  it("are the setup's own, longer than the 60 s per-test default", () => {
    assert.ok(LOAD_WAIT_MS > 60_000);
    assert.ok(READY_BUDGET_MS >= 2 * LOAD_WAIT_MS, "room for at least one safe reload");
    assert.ok(SETUP_TIMEOUT_MS > READY_BUDGET_MS + 60_000, "room for sign-in and the steps after");
  });
});

describe("isSummaryUrl", () => {
  it("matches the summary route on any origin, with or without a query", () => {
    assert.equal(isSummaryUrl("http://localhost:4000/onboarding/summary"), true);
    assert.equal(isSummaryUrl("http://localhost:4002/onboarding/summary?x=1"), true);
  });

  it("does not match a page route, another endpoint or junk", () => {
    assert.equal(isSummaryUrl("http://localhost:3200/onboarding/academy"), false);
    assert.equal(isSummaryUrl("http://localhost:4000/onboarding/summary/extra"), false);
    assert.equal(isSummaryUrl("not a url"), false);
  });
});

describe("readinessError", () => {
  it("names the persona, what it waited for, the time and what it saw", () => {
    const e = readinessError(
      "owner",
      [{ kind: "no-answer" }, { kind: "answered", status: 503 }, { kind: "no-answer" }],
      240_400,
    );
    assert.match(e.message, /for owner/);
    assert.match(e.message, /GET \/onboarding\/summary to answer 2xx/);
    assert.match(e.message, /waited 240 s over 3 load\(s\)/);
    assert.match(e.message, /saw no answer, HTTP 503, no answer/);
    assert.match(e.message, /too slow or down/);
  });

  it("says a reload cannot fix an answer like 401", () => {
    const e = readinessError("frontDesk", [{ kind: "answered", status: 401 }], 1_200);
    assert.match(e.message, /HTTP 401, which a reload cannot fix/);
  });
});
