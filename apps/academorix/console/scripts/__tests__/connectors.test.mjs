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
  webhooksStatus,
} from "../../src/components/dashboard/settings/connectors/registry.ts";
import {
  deliveryLifecycle,
  endpointInput,
  isReplayable,
} from "../../src/components/dashboard/settings/connectors/webhooks-model.ts";

const locale = (l) =>
  JSON.parse(
    readFileSync(
      new URL(`../../../../../packages/figentra/i18n/assets/lang/${l}.json`, import.meta.url),
      "utf8",
    ),
  );
const en = locale("en");

test("every connector's description and capabilities are in the catalog", () => {
  for (const c of CONNECTORS)
    for (const key of [c.description, ...c.capabilities]) assert.ok(en[key], `${c.id}: ${key}`);
  for (const s of ["connected", "attention", "off", "soon"])
    assert.ok(en[`console.settings.connectors.status.${s}`], s);
});

test("connector permissions (row 12.8): every connectable app says what data it can access; `soon` ones say nothing yet", () => {
  for (const c of CONNECTORS) {
    if (c.soon) assert.equal(c.access, undefined, c.id);
    else assert.ok(c.access && c.access.length > 0, c.id);
  }
});

test("connector permissions (row 12.8): every access line is translated in en, ar and ru", () => {
  const keys = CONNECTORS.flatMap((c) => c.access ?? []);
  for (const l of ["en", "ar", "ru"]) {
    const dict = locale(l);
    for (const k of keys) assert.ok(dict[k], `${l}: ${k}`);
  }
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

test("webhooks (row 2.35): status, delivery chips, replay and the drawer body", () => {
  assert.equal(webhooksStatus({ items: [] }), "off");
  assert.equal(webhooksStatus({ items: [{ enabled: false }, { enabled: true }] }), "connected");
  assert.equal(webhooksStatus({ items: [{ enabled: false }] }), "attention");
  assert.equal(deliveryLifecycle("succeeded"), "active");
  assert.equal(deliveryLifecycle("retrying"), "processing");
  assert.equal(deliveryLifecycle("failed"), "failed");
  assert.equal(isReplayable("failed"), true);
  assert.equal(isReplayable("succeeded"), true);
  assert.equal(isReplayable("retrying"), false);
  assert.equal(isReplayable("pending"), false);
  assert.deepEqual(
    endpointInput({
      url: " https://hooks.example.com/a ",
      events: ["invoice.paid"],
      description: " ",
    }),
    { url: "https://hooks.example.com/a", events: ["invoice.paid"], description: null },
  );
  assert.equal(endpointInput({ url: "http://hooks.example.com", events: ["invoice.paid"] }), null);
  assert.equal(endpointInput({ url: "https://hooks.example.com", events: [] }), null);
  assert.equal(
    endpointInput({
      url: "https://hooks.example.com",
      events: ["x"],
      description: "d".repeat(201),
    }),
    null,
  );
});
