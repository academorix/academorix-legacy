import assert from "node:assert/strict";
import { test } from "node:test";

import { guardianReturnTierNotice, SAFEGUARDING_SETTINGS_PATH } from "./guardian-return-model.ts";

test("a standard return shows no notice", () => {
  assert.equal(guardianReturnTierNotice("standard"), null);
});

test("a removal says up front that it needs the safeguarding lead, with nothing to open", () => {
  assert.deepEqual(guardianReturnTierNotice("safeguarding_lead"), {
    kind: "info",
    messageKey: "console.people.guardianReturn.tier.safeguardingLead",
    action: null,
  });
});

test("an academy with no safeguarding lead is told to assign one, linked to Settings → Safeguarding", () => {
  const n = guardianReturnTierNotice("no_safeguarding_lead");
  assert.equal(n?.kind, "warning");
  assert.equal(n?.messageKey, "console.people.guardianReturn.tier.noSafeguardingLead");
  assert.deepEqual(n?.action, {
    to: SAFEGUARDING_SETTINGS_PATH,
    labelKey: "console.people.guardianReturn.tier.noSafeguardingLead.action",
  });
  assert.equal(SAFEGUARDING_SETTINGS_PATH, "/settings/safeguarding");
});
