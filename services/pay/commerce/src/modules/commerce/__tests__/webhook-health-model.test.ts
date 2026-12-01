/**
 * Pure tests of `GET /health/payments-webhook` (ACA-2933): the words for each fact, the
 * composition of the probes and the 15-second hold. No Encore runtime, no database, no Stripe.
 */
import { describe, expect, it, vi } from "vitest";

import {
  WEBHOOK_CACHE_MS,
  WEBHOOK_STUCK_MS,
  cachedPaymentsWebhookCheck,
  checkPaymentsWebhook,
  paymentsWebhookHealth,
} from "../actions/webhook-health-model";

const NOW = Date.parse("2026-11-30T21:00:00.000Z");
const healthy = { database: true, signing: true, stuckEvents: 0 };

describe("paymentsWebhookHealth", () => {
  it("is ok when the database answers, both endpoints can verify and nothing is stuck", () => {
    expect(paymentsWebhookHealth(healthy, NOW)).toEqual({
      ok: true,
      status: "ok",
      checks: { database: "ok", signing: "ok", events: "ok" },
      checkedAt: "2026-11-30T21:00:00.000Z",
    });
  });

  it("is degraded when an event is stuck", () => {
    expect(paymentsWebhookHealth({ ...healthy, stuckEvents: 2 }, NOW)).toMatchObject({
      ok: false,
      status: "degraded",
      checks: { events: "stuck" },
    });
  });

  it("is degraded when a signing secret is missing", () => {
    expect(paymentsWebhookHealth({ ...healthy, signing: false }, NOW)).toMatchObject({
      ok: false,
      checks: { signing: "missing", events: "ok" },
    });
  });

  it("is degraded with events unknown when the database does not answer", () => {
    expect(
      paymentsWebhookHealth({ database: false, signing: true, stuckEvents: null }, NOW),
    ).toMatchObject({ ok: false, checks: { database: "fail", events: "unknown" } });
  });

  it("never carries the count", () => {
    const body = JSON.stringify(paymentsWebhookHealth({ ...healthy, stuckEvents: 4321 }, NOW));
    expect(body).not.toContain("4321");
  });

  it("waits past the handler's own 6-hour retry window before calling an event stuck", () => {
    expect(WEBHOOK_STUCK_MS).toBeGreaterThan(6 * 60 * 60_000);
  });
});

describe("checkPaymentsWebhook", () => {
  it("turns a database error into a fail, never a rejection", async () => {
    const out = await checkPaymentsWebhook(
      {
        stuckEvents: async () => {
          throw new Error("connection refused");
        },
        signing: () => true,
      },
      NOW,
    );
    expect(out).toMatchObject({ ok: false, checks: { database: "fail", events: "unknown" } });
  });

  it("treats a throwing signing read as missing", async () => {
    const out = await checkPaymentsWebhook(
      {
        stuckEvents: async () => 0,
        signing: () => {
          throw new Error("unreadable");
        },
      },
      NOW,
    );
    expect(out).toMatchObject({ ok: false, checks: { signing: "missing", database: "ok" } });
  });
});

describe("cachedPaymentsWebhookCheck", () => {
  it("queries once per 15 seconds and shares the answer", async () => {
    let now = NOW;
    const stuckEvents = vi.fn(async () => 0);
    const check = cachedPaymentsWebhookCheck({ stuckEvents, signing: () => true }, () => now);
    await check();
    await check();
    expect(stuckEvents).toHaveBeenCalledTimes(1);
    now += WEBHOOK_CACHE_MS;
    await check();
    expect(stuckEvents).toHaveBeenCalledTimes(2);
  });
});
