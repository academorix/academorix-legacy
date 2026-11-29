import { describe, expect, it, vi } from "vitest";

import type { RouteContext } from "../routes";
import { WEBHOOKS_ROUTES } from "../routes-webhooks";

const endpoint = {
  id: "whe_1",
  url: "https://example.com/hook",
  description: null,
  events: ["invoice.paid"],
  enabled: true,
  createdAt: "2026-10-18T00:00:00Z",
  updatedAt: "2026-10-18T00:00:00Z",
};

function ctx() {
  const webhooks = {
    createEndpoint: vi.fn(async () => ({ endpoint, secret: "whsec_x" })),
    updateEndpoint: vi.fn(async () => endpoint),
    rotateSecret: vi.fn(async () => ({ endpoint, secret: "whsec_y" })),
    sendTest: vi.fn(async () => ({ deliveryId: "whd_1" })),
    listDeliveries: vi.fn(async () => ({ items: [], nextCursor: null })),
    replayDelivery: vi.fn(async () => ({})),
  };
  const c = {
    enc: { webhooks },
    now: () => 0,
    tenancyChanged: () => undefined,
  } as unknown as RouteContext;
  return { c, webhooks };
}

describe("webhooks routes (rows 20.29 + 2.35)", () => {
  it("create: forwards the idempotency key, url, events and a null description", async () => {
    const { c, webhooks } = ctx();
    const r = await WEBHOOKS_ROUTES.createWebhookEndpoint!.impl(c)({
      idempotencyKey: "k1",
      url: endpoint.url,
      events: ["invoice.paid"],
    });
    expect(webhooks.createEndpoint).toHaveBeenCalledWith({
      idempotencyKey: "k1",
      url: endpoint.url,
      events: ["invoice.paid"],
      description: null,
    });
    expect(r.secret).toBe("whsec_x");
  });

  it("update: the id goes in the path, only the given fields in the body", async () => {
    const { c, webhooks } = ctx();
    await WEBHOOKS_ROUTES.updateWebhookEndpoint!.impl(c)({
      id: "whe_1",
      idempotencyKey: "k2",
      enabled: false,
    });
    expect(webhooks.updateEndpoint).toHaveBeenCalledWith("whe_1", {
      idempotencyKey: "k2",
      url: undefined,
      events: undefined,
      description: undefined,
      enabled: false,
    });
  });

  it("rotate, test and replay carry the idempotency key", async () => {
    const { c, webhooks } = ctx();
    await WEBHOOKS_ROUTES.rotateWebhookSecret!.impl(c)({ id: "whe_1", idempotencyKey: "k3" });
    await WEBHOOKS_ROUTES.sendWebhookTest!.impl(c)({ id: "whe_1", idempotencyKey: "k4" });
    await WEBHOOKS_ROUTES.replayWebhookDelivery!.impl(c)({ id: "whd_1", idempotencyKey: "k5" });
    expect(webhooks.rotateSecret).toHaveBeenCalledWith("whe_1", { idempotencyKey: "k3" });
    expect(webhooks.sendTest).toHaveBeenCalledWith("whe_1", { idempotencyKey: "k4" });
    expect(webhooks.replayDelivery).toHaveBeenCalledWith("whd_1", { idempotencyKey: "k5" });
  });

  it("deliveries: no filter is an empty query", async () => {
    const { c, webhooks } = ctx();
    await WEBHOOKS_ROUTES.webhookDeliveries!.impl(c)();
    expect(webhooks.listDeliveries).toHaveBeenCalledWith({
      endpointId: undefined,
      status: undefined,
      cursor: undefined,
      limit: undefined,
    });
  });
});
