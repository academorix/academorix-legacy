import assert from "node:assert/strict";
import { test } from "node:test";

import { parseSettingsSheet, settingsSectionsFor } from "./settings-window.ts";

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

test("every official has their own devices; the rest follow the server's capabilities", () => {
  const can = (over: object) =>
    ({
      sections: ["settings"],
      viewAccess: false,
      viewAudit: false,
      managePlan: false,
      manageSettings: false,
      ...over,
    }) as unknown as Parameters<typeof settingsSectionsFor>[0];
  assert.deepEqual(settingsSectionsFor(can({ sections: [] })), ["devices"]);
  assert.deepEqual(settingsSectionsFor(can({})), ["devices"]);
  assert.deepEqual(settingsSectionsFor(can({ viewAudit: true })), ["audit", "security", "devices"]);
  // Keys are the settings manager's; the security log is read by the audit or the settings role (the page then
  // asks the identity service whether the caller administers the authority).
  assert.deepEqual(settingsSectionsFor(can({ manageSettings: true })), [
    "sign-in",
    "brand",
    "connections",
    "api-keys",
    "boundaries",
    "security",
    "devices",
  ]);
  assert.deepEqual(
    settingsSectionsFor(
      can({ viewAccess: true, manageSettings: true, viewAudit: true, managePlan: true }),
    ),
    [
      "officials",
      "approvals",
      "sign-in",
      "brand",
      "connections",
      "api-keys",
      "boundaries",
      "audit",
      "security",
      "plan",
      "devices",
    ],
  );
});
