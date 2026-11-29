import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { endpointHealth, overallHealth } from "../webhooks-model.ts";

const d = (
  endpointId: string,
  status: "succeeded" | "failed" | "pending" | "retrying",
  at: string,
  extra: { code?: number; error?: string; ms?: number } = {},
) => ({
  endpointId,
  status,
  lastStatusCode: extra.code ?? null,
  lastError: extra.error ?? null,
  durationMs: extra.ms ?? null,
  lastAttemptAt: at,
  createdAt: at,
});

describe("endpoint health", () => {
  it("rates each endpoint from its own deliveries", () => {
    const rows = endpointHealth(
      [
        { id: "a", enabled: true },
        { id: "b", enabled: true },
        { id: "c", enabled: true },
        { id: "p", enabled: false },
      ],
      [
        d("a", "succeeded", "2026-11-20T10:00:00Z", { ms: 100 }),
        d("a", "succeeded", "2026-11-20T11:00:00Z", { ms: 300 }),
        d("a", "pending", "2026-11-20T12:00:00Z"),
        d("b", "failed", "2026-11-20T09:00:00Z", { code: 500 }),
        d("b", "succeeded", "2026-11-20T10:00:00Z", { ms: 50 }),
        d("b", "failed", "2026-11-20T11:00:00Z", { error: "timeout" }),
        d("p", "failed", "2026-11-20T11:00:00Z"),
      ],
    );
    const [a, b, c, p] = rows;
    assert.equal(a!.state, "healthy");
    assert.equal(a!.successPercent, 100);
    assert.equal(a!.inFlight, 1);
    assert.equal(a!.medianMs, 200);
    assert.equal(a!.lastFailure, null);
    assert.equal(b!.state, "failing");
    assert.equal(b!.successPercent, 33);
    assert.deepEqual(b!.lastFailure, { code: "timeout", at: "2026-11-20T11:00:00Z" });
    assert.equal(c!.state, "quiet");
    assert.equal(c!.successPercent, null);
    assert.equal(p!.state, "paused");
    assert.equal(overallHealth(rows), "failing");
  });

  it("calls an old failure degraded once later deliveries arrive", () => {
    const deliveries = [d("a", "failed", "2026-11-20T09:00:00Z", { code: 502 })];
    for (let i = 10; i < 20; i++) deliveries.push(d("a", "succeeded", `2026-11-20T${i}:00:00Z`));
    const [a] = endpointHealth([{ id: "a", enabled: true }], deliveries);
    assert.equal(a!.state, "degraded");
    assert.equal(a!.successPercent, 90);
    assert.deepEqual(a!.lastFailure, { code: "http_502", at: "2026-11-20T09:00:00Z" });
  });

  it("has no lead without endpoints and says paused when all are paused", () => {
    assert.equal(overallHealth([]), null);
    assert.equal(overallHealth(endpointHealth([{ id: "a", enabled: false }], [])), "paused");
  });
});
