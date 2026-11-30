#!/usr/bin/env node
/* Spec 057 V.29: which keys Settings → Member defaults shows. */
import assert from "node:assert/strict";
import { test } from "node:test";

import { memberDefaultGroups } from "../../src/components/dashboard/settings/framework/member-defaults.ts";

const meta = (key, over = {}) => ({
  key,
  scopes: ["tenant", "user"],
  sensitivity: "public",
  page: "appearance",
  group: "language",
  order: 1,
  customPage: null,
  operatorOnly: false,
  ...over,
});

const form = Object.fromEntries(
  [
    meta("appearance.digits", { order: 2 }),
    meta("appearance.appIcon", { group: "icon" }),
    meta("locale.weekStart", { group: "formats" }),
    meta("privacy.leaderboards", { page: "privacy", group: "profile" }),
    meta("appearance.mode", { scopes: ["user"] }),
    meta("payments.autopay.allowed", { scopes: ["tenant"] }),
    meta("modules.athletes", { operatorOnly: true }),
    meta("notifications.quietHours", { customPage: "notifications" }),
    meta("x.secret", { sensitivity: "secret" }),
  ].map((m) => [m.key, m]),
);

test("only member keys the academy can also set", () => {
  const keys = memberDefaultGroups(form).flatMap((g) => g.keys.map((k) => k.key));
  assert.deepEqual(keys.sort(), [
    "appearance.appIcon",
    "appearance.digits",
    "locale.weekStart",
    "privacy.leaderboards",
  ]);
});

test("grouped by page, keys in declared group then order", () => {
  const groups = memberDefaultGroups(form);
  assert.deepEqual(
    groups.map((g) => g.page),
    ["appearance", "privacy"],
  );
  assert.deepEqual(
    groups[0].keys.map((k) => k.key),
    ["locale.weekStart", "appearance.appIcon", "appearance.digits"],
  );
});

test("an empty form gives no groups", () => {
  assert.deepEqual(memberDefaultGroups({}), []);
});
