import { buildRegistry, defineSettings } from "@academorix/settings";
import { describe, expect, it } from "vitest";

import { createSettingsClient, FRESH_MS, STALE_MS } from "../settings-client";

/* Property 14: consumers degrade safely (cache → refresh on event → stale ≤ 10 min → defaults). */

const registry = buildRegistry([
  defineSettings("t", {
    "a.b": {
      type: "integer",
      default: 8,
      scopes: ["tenant"],
      permission: { tenant: "x" },
      sensitivity: "public",
      i18n: { label: "l" },
      page: "p",
      group: "g",
      surfaces: ["console"],
    },
  }),
]);

function harness() {
  let t = 0;
  let value = 12;
  let down = false;
  let calls = 0;
  const client = createSettingsClient({
    registry,
    now: () => t,
    fetch: async () => {
      calls++;
      if (down) throw new Error("unavailable");
      return { version: 1, entries: [{ key: "a.b", value }] };
    },
  });
  return {
    client,
    advance: (ms: number) => (t += ms),
    set: (v: number) => (value = v),
    outage: (d: boolean) => (down = d),
    calls: () => calls,
  };
}

describe("settings client", () => {
  it("caches per tenant and refetches after an invalidation", async () => {
    const h = harness();
    expect(await h.client.value("ten_a", "a.b")).toBe(12);
    h.set(14);
    expect(await h.client.value("ten_a", "a.b")).toBe(12);
    expect(h.client.lastSource()).toBe("fresh");
    h.client.invalidate("ten_a");
    expect(await h.client.value("ten_a", "a.b")).toBe(14);
    expect(h.calls()).toBe(2);
  });

  it("serves the stale set for up to 10 minutes, then the defaults", async () => {
    const h = harness();
    await h.client.value("ten_a", "a.b");
    h.outage(true);
    h.advance(FRESH_MS + 1);
    expect(await h.client.value("ten_a", "a.b")).toBe(12);
    expect(h.client.lastSource()).toBe("stale");
    h.advance(STALE_MS);
    expect(await h.client.value("ten_a", "a.b")).toBe(8);
    expect(h.client.lastSource()).toBe("defaults");
  });

  it("a platform change (null tenant) drops every tenant", async () => {
    const h = harness();
    await h.client.value("ten_a", "a.b");
    await h.client.value("ten_b", "a.b");
    h.client.invalidate(null);
    await h.client.value("ten_a", "a.b");
    await h.client.value("ten_b", "a.b");
    expect(h.calls()).toBe(4);
  });
});
