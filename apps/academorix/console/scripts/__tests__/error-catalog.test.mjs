#!/usr/bin/env node
/* Spec 056 §15: every error category and action has i18n catalog entries in en, ar, ru */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { ACTION, ERROR_CATEGORIES } from "../../src/components/platform/errors.ts";

const en = JSON.parse(
  readFileSync(
    new URL("../../../../../packages/figentra/i18n/assets/lang/en.json", import.meta.url),
    "utf-8",
  ),
);
const ar = JSON.parse(
  readFileSync(
    new URL("../../../../../packages/figentra/i18n/assets/lang/ar.json", import.meta.url),
    "utf-8",
  ),
);
const ru = JSON.parse(
  readFileSync(
    new URL("../../../../../packages/figentra/i18n/assets/lang/ru.json", import.meta.url),
    "utf-8",
  ),
);

test("every category has a title and body in en, ar and ru", () => {
  for (const cat of ERROR_CATEGORIES) {
    // unavailable has its own special handling
    if (cat === "unavailable") {
      assert.ok(
        en["console.error.unavailable.title"],
        `en missing console.error.unavailable.title`,
      );
      assert.ok(en["console.error.unavailable.body"], `en missing console.error.unavailable.body`);
      assert.ok(
        ar["console.error.unavailable.title"],
        `ar missing console.error.unavailable.title`,
      );
      assert.ok(ar["console.error.unavailable.body"], `ar missing console.error.unavailable.body`);
      assert.ok(
        ru["console.error.unavailable.title"],
        `ru missing console.error.unavailable.title`,
      );
      assert.ok(ru["console.error.unavailable.body"], `ru missing console.error.unavailable.body`);
    } else {
      assert.ok(en[`console.error.${cat}.title`], `en missing console.error.${cat}.title`);
      assert.ok(en[`console.error.${cat}.body`], `en missing console.error.${cat}.body`);
      assert.ok(ar[`console.error.${cat}.title`], `ar missing console.error.${cat}.title`);
      assert.ok(ar[`console.error.${cat}.body`], `ar missing console.error.${cat}.body`);
      assert.ok(ru[`console.error.${cat}.title`], `ru missing console.error.${cat}.title`);
      assert.ok(ru[`console.error.${cat}.body`], `ru missing console.error.${cat}.body`);
    }
  }
});

test("every action hint has a label in en, ar and ru", () => {
  const actionKeys = {
    retry: "console.state.retry",
    reload: "console.error.reload",
    signIn: "console.error.signIn",
    settings: "console.error.openSettings",
  };

  const usedActions = new Set(Object.values(ACTION));
  for (const [action, key] of Object.entries(actionKeys)) {
    if (!usedActions.has(action)) continue;
    assert.ok(en[key], `en missing ${key} for action ${action}`);
    assert.ok(ar[key], `ar missing ${key} for action ${action}`);
    assert.ok(ru[key], `ru missing ${key} for action ${action}`);
  }
});
