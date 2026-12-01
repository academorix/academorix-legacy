// Academorix file contract:
// Purpose: a bridge call is refused from another origin, a sub-frame, an unknown window, a gone frame or for a key the window lacks.
// Boundary: pure function tests.
// Runtime: node --test.
// Governing contract: functions/check-sender.function.ts; ADR 0251.

import assert from "node:assert/strict";
import { test } from "node:test";

import type { WindowLabel } from "../../constants/windows.constant.ts";
import { admitSender, type SenderFacts } from "../check-sender.function.ts";

const allow: Readonly<Record<string, readonly WindowLabel[]>> = { "auth.get_token": ["main"] };
const ok: SenderFacts = {
  frameUrl: "app://console/people/athletes",
  isMainFrame: true,
  window: "main",
};

test("the main frame of our window on app://console is admitted for its key", () => {
  assert.deepEqual(admitSender(ok, "auth.get_token", allow), { window: "main" });
});

test("anything else is refused", () => {
  assert.equal(
    admitSender({ ...ok, frameUrl: "https://console.academorix.com/" }, "auth.get_token", allow),
    null,
  );
  assert.equal(
    admitSender({ ...ok, frameUrl: "app://console.evil/" }, "auth.get_token", allow),
    null,
  );
  assert.equal(
    admitSender({ ...ok, frameUrl: "file:///index.html" }, "auth.get_token", allow),
    null,
  );
  assert.equal(admitSender({ ...ok, frameUrl: null }, "auth.get_token", allow), null);
  assert.equal(admitSender({ ...ok, frameUrl: "::" }, "auth.get_token", allow), null);
  assert.equal(admitSender({ ...ok, isMainFrame: false }, "auth.get_token", allow), null);
  assert.equal(admitSender({ ...ok, window: null }, "auth.get_token", allow), null);
  assert.equal(admitSender(ok, "auth.set_token", allow), null);
  assert.equal(admitSender(ok, "toString", allow), null);
  assert.equal(admitSender(ok, "__proto__", allow), null);
});
