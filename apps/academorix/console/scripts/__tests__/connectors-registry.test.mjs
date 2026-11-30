#!/usr/bin/env node
/* Row 20.36: the connectors registry — ids, config links, search and status mappers. */
import assert from "node:assert/strict";
import { test } from "node:test";

import {
  CONNECTORS,
  calendarStatus,
  connectorById,
  filterConnectors,
  footbarStatus,
  smsStatus,
  stripeStatus,
  webhooksStatus,
} from "../../src/components/dashboard/settings/connectors/registry.ts";

test("ids are unique; live connectors have a config page, soon ones do not", () => {
  assert.equal(new Set(CONNECTORS.map((c) => c.id)).size, CONNECTORS.length);
  for (const c of CONNECTORS) assert.equal(Boolean(c.configHref), !c.soon, c.id);
  assert.equal(connectorById("nope"), undefined);
});

test("the registry is built on the domain catalogue: same ids, categories and unlocks", async () => {
  const { INTEGRATIONS } = await import("@academorix/domain/integrations");
  assert.deepEqual(CONNECTORS.map((c) => c.id).sort(), INTEGRATIONS.map((i) => i.id).sort());
  for (const i of INTEGRATIONS) {
    const c = connectorById(i.id);
    assert.equal(c?.category, i.category, i.id);
    assert.deepEqual(c?.unlocks, i.unlocks, i.id);
    assert.equal(Boolean(c?.soon), Boolean(i.soon), i.id);
  }
});

test("search matches name, category and description", () => {
  const none = () => "";
  assert.equal(filterConnectors(CONNECTORS, "  ", none).length, CONNECTORS.length);
  assert.deepEqual(
    filterConnectors(CONNECTORS, "STRIPE", none).map((c) => c.id),
    ["stripe"],
  );
  assert.deepEqual(
    filterConnectors(CONNECTORS, "developer", none).map((c) => c.id),
    ["webhooks"],
  );
  assert.equal(filterConnectors(CONNECTORS, "zzz", none).length, 0);
});

test("status mappers follow the server's answer", () => {
  assert.equal(stripeStatus({ state: "active" }), "connected");
  assert.equal(stripeStatus({ state: "not_started" }), "off");
  assert.equal(smsStatus({ provider: "twilio", status: "verified" }, "unifonic"), "off");
  assert.equal(smsStatus({ provider: "twilio", status: "verified" }, "twilio"), "connected");
  assert.equal(
    footbarStatus({ connections: [{ status: "needs_reconnect" }, { status: "connected" }] }),
    "attention",
  );
  assert.equal(webhooksStatus({ items: [] }), "off");
  assert.equal(webhooksStatus({ items: [{ enabled: false }] }), "attention");
  assert.equal(webhooksStatus({ items: [{ enabled: true }] }), "connected");
  assert.equal(calendarStatus({ links: [1] }), "connected");
});

test("#45: attention reasons and accounts follow the server's answer", async () => {
  const r = await import("../../src/components/dashboard/settings/connectors/registry.ts");
  assert.equal(r.stripeReason({ state: "active", currentlyDue: [], paused: false }), null);
  assert.deepEqual(
    r.stripeReason({ state: "restricted", currentlyDue: ["a", "b"], paused: true }),
    {
      key: "console.settings.connectors.reason.stripeDue",
      values: { count: 2 },
    },
  );
  assert.deepEqual(
    r.smsReason({ provider: "twilio", status: "paused", pausedReason: "Number blocked" }, "twilio"),
    { text: "Number blocked" },
  );
  assert.equal(r.calendarStatus({ links: [{ status: "needs_reauth" }] }), "attention");
  assert.deepEqual(
    r.calendarReason({ links: [{ status: "needs_reauth" }, { status: "connected" }] }),
    {
      key: "console.settings.connectors.reason.calendarReauth",
      values: { count: 1 },
    },
  );
  assert.equal(r.webhooksReason({ items: [{ enabled: true }] }), null);
  assert.deepEqual(r.stripeAccounts({ connected: false }), []);
  const [w] = r.webhookAccounts({
    items: [
      { id: "we_1", url: "https://x.test/h", description: null, enabled: false, updatedAt: "t" },
    ],
  });
  assert.equal(w.name, "https://x.test/h");
  assert.equal(w.status, "attention");
  for (const c of r.CONNECTORS) assert.equal(Boolean(c.danger), !c.soon, c.id);
});
