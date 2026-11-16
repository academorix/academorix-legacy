import assert from "node:assert/strict";
import { test } from "node:test";

import { parseSettingsSheet } from "./settings-window.ts";

test("a form over Settings is named beside its section", () => {
  assert.equal(
    parseSettingsSheet(new URLSearchParams("settings=approvals&sheet=add-chain")),
    "add-chain",
  );
  assert.equal(
    parseSettingsSheet(new URLSearchParams("settings=connections&sheet=add-connection")),
    "add-connection",
  );
});

test("a form name under another section, or an unknown one, opens nothing", () => {
  assert.equal(parseSettingsSheet(new URLSearchParams("settings=brand&sheet=add-chain")), null);
  assert.equal(parseSettingsSheet(new URLSearchParams("sheet=add-chain")), null);
  assert.equal(parseSettingsSheet(new URLSearchParams("settings=approvals&sheet=nope")), null);
});
