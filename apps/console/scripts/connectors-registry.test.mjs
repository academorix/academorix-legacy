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
} from "../src/components/dashboard/settings/connectors/registry.ts";

test("ids are unique; live connectors have a config page, soon ones do not", () => {
  assert.equal(new Set(CONNECTORS.map((c) => c.id)).size, CONNECTORS.length);
  for (const c of CONNECTORS) assert.equal(Boolean(c.configHref), !c.soon, c.id);
  assert.equal(connectorById("nope"), undefined);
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
