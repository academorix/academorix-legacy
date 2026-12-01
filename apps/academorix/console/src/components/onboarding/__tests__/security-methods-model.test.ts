import assert from "node:assert/strict";
import { test } from "node:test";

import { dayMonthYear, methodActions, methodRows } from "../security-methods-model.ts";

test("one row per passkey, newest first, then the authenticator app", () => {
  const rows = methodRows(
    [
      { id: "a", name: "Old laptop", createdAt: "2026-10-01T09:00:00.000Z" },
      { id: "b", name: "  ", createdAt: "2026-11-23T09:00:00.000Z" },
      { id: "c", name: null, createdAt: null },
    ],
    true,
  );
  assert.deepEqual(
    rows.map((r) => r.id),
    ["b", "a", "c", "totp"],
  );
  assert.deepEqual(rows[0], {
    kind: "passkey",
    id: "b",
    name: null,
    addedAt: "2026-11-23T09:00:00.000Z",
  });
});

test("no rows when nothing is set up", () => {
  assert.deepEqual(methodRows([], false), []);
});

test("offers a passkey where one can be made and a backup while two-step is off", () => {
  assert.deepEqual(methodActions({ totp: false, passkeyAvailable: true }), {
    addPasskey: true,
    addBackup: true,
  });
  assert.deepEqual(methodActions({ totp: true, passkeyAvailable: false }), {
    addPasskey: false,
    addBackup: false,
  });
});

test("dates read day, short month, year", () => {
  assert.equal(dayMonthYear("2026-11-23T12:00:00.000Z", "en"), "23 Nov 2026");
  assert.equal(dayMonthYear("2026-11-23T12:00:00.000Z", "en-US"), "23 Nov 2026");
  assert.equal(dayMonthYear(null, "en"), "");
  assert.equal(dayMonthYear("not a date", "en"), "");
});
