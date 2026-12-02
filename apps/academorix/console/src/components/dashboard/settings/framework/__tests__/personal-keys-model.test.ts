import assert from "node:assert/strict";
import { test } from "node:test";

import { personalKeysWithoutHome } from "../personal-keys-model";

const f = (key: string, page: string, group: string) => ({
  key,
  page,
  group,
  scopes: ["user"],
  surfaces: ["console"],
});

test("a rendered group and a hand-built prefix have a home", () => {
  const forms = {
    a: f("calendar.overlay.enabled", "general", "calendar"),
    b: f("ai.hints.suggest", "assistant", "preferences"),
  };
  assert.deepEqual(personalKeysWithoutHome(forms), []);
});

test("a new personal key in no group is reported", () => {
  const forms = { a: f("payments.autopay.enabled", "payments", "autopay") };
  assert.deepEqual(personalKeysWithoutHome(forms), ["payments.autopay.enabled"]);
});

test("operator-only and tenant-only keys are ignored", () => {
  const forms = {
    a: { ...f("modules.x", "modules", "catalogue"), operatorOnly: true },
    b: { ...f("tenant.only", "general", "units"), scopes: ["tenant"] },
  };
  assert.deepEqual(personalKeysWithoutHome(forms), []);
});
