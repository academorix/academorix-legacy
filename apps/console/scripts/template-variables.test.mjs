#!/usr/bin/env node
/*
 * Spec 5/5.1 (notification-templates-console): pure helpers for template variable handling.
 *   node --test scripts/*.test.mjs    (= `pnpm --filter @academorix/console test`)
 */
import assert from "node:assert/strict";
import { test } from "node:test";

import {
  insertVariable,
  variablesIn,
} from "../src/components/dashboard/notifications/template-variables.ts";

test("insertVariable: inserts at the start", () => {
  const result = insertVariable("", 0, "athlete_name");
  assert.equal(result.text, "{{athlete_name}}");
  assert.equal(result.caret, 16);
});

test("insertVariable: inserts in the middle", () => {
  const result = insertVariable("Hello , welcome", 6, "name");
  assert.equal(result.text, "Hello {{name}}, welcome");
  assert.equal(result.caret, 14);
});

test("insertVariable: inserts at the end", () => {
  const result = insertVariable("Hello ", 6, "team");
  assert.equal(result.text, "Hello {{team}}");
  assert.equal(result.caret, 14); // "Hello ".length + "{{team}}".length
});

test("variablesIn: extracts unique names", () => {
  const vars = variablesIn("Hello {{athlete_name}}, your session on {{date}} is confirmed.");
  assert.deepEqual(vars, ["athlete_name", "date"]);
});

test("variablesIn: returns unique names in order of first appearance", () => {
  const vars = variablesIn("{{a}} {{b}} {{a}} {{c}}");
  assert.deepEqual(vars, ["a", "b", "c"]);
});

test("variablesIn: returns empty array when no variables", () => {
  assert.deepEqual(variablesIn("No variables here"), []);
});

test("variablesIn: handles empty string", () => {
  assert.deepEqual(variablesIn(""), []);
});

test("variablesIn: matches underscore and numbers", () => {
  const vars = variablesIn("{{var_1}} {{Var_2}} {{v3}}");
  assert.deepEqual(vars, ["var_1", "Var_2", "v3"]);
});
