import assert from "node:assert/strict";
import { test } from "node:test";

import type { ApiKey, ApiKeysView } from "@academorix/oversight-api";

import {
  activeCount,
  createState,
  DAY_MS,
  endOf,
  expiresAtOf,
  expiryChoices,
  rowActions,
  scopesIn,
  validateKey,
} from "../api-keys.function.ts";

const NOW = "2026-11-16T10:00:00.000Z";
const key = (over: Partial<ApiKey> = {}): ApiKey =>
  ({
    id: "k1",
    name: "Pool figures",
    scopes: ["import_reports"],
    state: "active",
    prefix: "ak_7f3a",
    createdAt: NOW,
    createdBy: null,
    expiresAt: null,
    lastUsedAt: null,
    revokedAt: null,
    revokedBy: null,
    rotatedFrom: null,
    ...over,
  }) as ApiKey;
const view = (keys: ApiKey[], over: Partial<ApiKeysView> = {}): ApiKeysView => ({
  keys,
  limits: { maxActive: 2, maxLifetimeDays: 365, overlapDays: 7 },
  can: { manage: true },
  ...over,
});

test("the lifetimes offered stay inside what the server allows", () => {
  assert.deepEqual(expiryChoices(365), [30, 90, 180, 365]);
  assert.deepEqual(expiryChoices(100), [30, 90]);
  assert.deepEqual(expiryChoices(10), [10]);
  assert.deepEqual(expiryChoices(0), []);
});

test("the end is worked out from the server's clock, or none", () => {
  assert.equal(expiresAtOf(NOW, null), undefined);
  assert.equal(expiresAtOf(NOW, 30), new Date(Date.parse(NOW) + 30 * DAY_MS).toISOString());
});

test("a key needs a name of 3 to 60 characters, a scope, and a lifetime the server allows", () => {
  const limits = { maxLifetimeDays: 365 };
  assert.deepEqual(
    validateKey({ name: "Pool figures", scopes: ["import_reports"], days: 90 }, limits),
    [],
  );
  assert.deepEqual(validateKey({ name: "  ab ", scopes: [], days: 400 }, limits), [
    "name",
    "scopes",
    "expires",
  ]);
  assert.deepEqual(
    validateKey({ name: "x".repeat(61), scopes: ["map_exchange"], days: null }, limits),
    ["name"],
  );
  assert.deepEqual(validateKey({ name: "abc", scopes: ["map_exchange"], days: 0 }, limits), [
    "expires",
  ]);
});

test("making a key: readonly without the right, limit at the number of active keys, else ok", () => {
  assert.equal(createState(view([key()])), "ok");
  assert.equal(createState(view([key(), key({ id: "k2" })])), "limit");
  assert.equal(createState(view([key(), key({ id: "k2", state: "revoked" })])), "ok");
  assert.equal(createState(view([], { can: { manage: false } })), "readonly");
  assert.equal(activeCount([key(), key({ state: "expired" })]), 1);
});

test("only an active key is replaced or revoked, and only by someone who manages keys", () => {
  assert.deepEqual(rowActions(key(), true), { rotate: true, revoke: true });
  assert.deepEqual(rowActions(key(), false), { rotate: false, revoke: false });
  assert.deepEqual(rowActions(key({ state: "revoked" }), true), { rotate: false, revoke: false });
  assert.deepEqual(rowActions(key({ state: "expired" }), true), { rotate: false, revoke: false });
});

test("how a key's end reads", () => {
  assert.equal(endOf(key(), NOW), "never");
  assert.equal(
    endOf(key({ expiresAt: new Date(Date.parse(NOW) + 3 * DAY_MS).toISOString() }), NOW),
    "soon",
  );
  assert.equal(
    endOf(key({ expiresAt: new Date(Date.parse(NOW) + 30 * DAY_MS).toISOString() }), NOW),
    "ends",
  );
  assert.equal(
    endOf(key({ expiresAt: new Date(Date.parse(NOW) - 1).toISOString() }), NOW),
    "ended",
  );
});

test("only the scopes the contract offers are sent, in its order", () => {
  assert.deepEqual(
    scopesIn(new Set(["map_exchange", "import_reports"]), ["import_reports", "map_exchange"]),
    ["import_reports", "map_exchange"],
  );
  assert.deepEqual(scopesIn(new Set(["map_exchange"]), ["import_reports", "map_exchange"]), [
    "map_exchange",
  ]);
  assert.deepEqual(scopesIn(new Set(["nope" as never]), ["import_reports"]), []);
});
