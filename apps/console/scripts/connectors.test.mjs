#!/usr/bin/env node
/*
 * Row 20.36: the connectors registry — every catalog key exists, search, and the status mappers.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import {
  calendarStatus,
  CONNECTORS,
  connectorById,
  filterConnectors,
  footbarStatus,
  smsStatus,
  stripeStatus,
} from "../src/components/dashboard/settings/connectors/registry.ts";

const en = JSON.parse(
  readFileSync(new URL("../../../packages/figentra/i18n/locales/en.json", import.meta.url), "utf8"),
);

test("every connector's description and capabilities are in the catalog", () => {
  for (const c of CONNECTORS)
    for (const key of [c.description, ...c.capabilities]) assert.ok(en[key], `${c.id}: ${key}`);
  for (const s of ["connected", "attention", "off", "soon"])
    assert.ok(en[`console.settings.connectors.status.${s}`], s);
});

test("ids are unique; a live connector has a config page, a soon one has none", () => {
  assert.equal(new Set(CONNECTORS.map((c) => c.id)).size, CONNECTORS.length);
  for (const c of CONNECTORS) assert.equal(!c.configHref, !!c.soon, c.id);
  assert.equal(connectorById("stripe")?.name, "Stripe");
  assert.equal(connectorById("nope"), undefined);
});

test("search matches name, category and description, case-insensitively", () => {
  const describe = (c) => en[c.description];
  assert.equal(filterConnectors(CONNECTORS, "", describe).length, CONNECTORS.length);
  assert.deepEqual(
    filterConnectors(CONNECTORS, "  STRIPE ", describe).map((c) => c.id),
    ["stripe"],
  );
  assert.ok(filterConnectors(CONNECTORS, "messaging", describe).some((c) => c.id === "twilio"));
  assert.ok(filterConnectors(CONNECTORS, "outlook", describe).some((c) => c.id === "calendar"));
  assert.deepEqual(filterConnectors(CONNECTORS, "zzz", describe), []);
});

test("Stripe: active is connected, onboarding/restricted need attention", () => {
  assert.equal(stripeStatus({ state: "active" }), "connected");
  assert.equal(stripeStatus({ state: "onboarding" }), "attention");
  assert.equal(stripeStatus({ state: "restricted" }), "attention");
  assert.equal(stripeStatus({ state: "not_started" }), "off");
});

test("SMS: only the chosen provider shows a status", () => {
  const v = { provider: "unifonic", status: "verified" };
  assert.equal(smsStatus(v, "unifonic"), "connected");
  assert.equal(smsStatus(v, "twilio"), "off");
  assert.equal(smsStatus({ provider: "twilio", status: "paused" }, "twilio"), "attention");
  assert.equal(smsStatus({ provider: "twilio", status: "unconfigured" }, "twilio"), "off");
});

test("Footbar and calendar", () => {
  assert.equal(footbarStatus({ connections: [] }), "off");
  assert.equal(footbarStatus({ connections: [{ status: "connected" }] }), "connected");
  assert.equal(
    footbarStatus({ connections: [{ status: "connected" }, { status: "needs_reconnect" }] }),
    "attention",
  );
  assert.equal(calendarStatus({ links: [] }), "off");
  assert.equal(calendarStatus({ links: [{}] }), "connected");
});
