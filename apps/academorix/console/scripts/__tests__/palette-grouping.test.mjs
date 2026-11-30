#!/usr/bin/env node
/* Command center categories + the "Ask the assistant" row (2026-11 shell review). */
import assert from "node:assert/strict";
import { test } from "node:test";

import {
  assistantPrompt,
  commandCategory,
  entityCategory,
  groupByCategory,
} from "../../src/components/platform/command-center/grouping.ts";

test("search hits fold into People, Teams, Documents, Records, Branches", () => {
  assert.equal(entityCategory("athlete"), "people");
  assert.equal(entityCategory("guardian"), "people");
  assert.equal(entityCategory("staff"), "people");
  assert.equal(entityCategory("team"), "teams");
  assert.equal(entityCategory("document"), "documents");
  assert.equal(entityCategory("invoice"), "records");
  assert.equal(entityCategory("branch"), "branches");
  assert.equal(entityCategory("something-new"), "records");
});

test("built-in commands fold into Pages, Create, Settings, Actions, Help", () => {
  assert.equal(commandCategory({ id: "nav.athletes", group: "navigate" }), "pages");
  assert.equal(commandCategory({ id: "create.athletes", group: "create" }), "create");
  assert.equal(commandCategory({ id: "settings.general", group: "settings" }), "settings");
  assert.equal(commandCategory({ id: "action.theme", group: "action" }), "actions");
  assert.equal(commandCategory({ id: "help.center", group: "help" }), "help");
  assert.equal(commandCategory({ id: "entity.athlete.ath_1", group: "navigate" }), "people");
});

test("sections come in a fixed order, empty ones are dropped, row order is kept", () => {
  const rows = [
    { id: "nav.b", group: "navigate" },
    { id: "settings.x", group: "settings" },
    { id: "entity.team.t1", group: "navigate" },
    { id: "nav.a", group: "navigate" },
    { id: "entity.athlete.a1", group: "navigate" },
    { id: "create.athletes", group: "create" },
  ];
  const sections = groupByCategory(rows, commandCategory);
  assert.deepEqual(
    sections.map((s) => s.category),
    ["people", "teams", "pages", "settings", "create"],
  );
  assert.deepEqual(
    sections.find((s) => s.category === "pages").items.map((r) => r.id),
    ["nav.b", "nav.a"],
  );
});

test("the assistant row carries the typed text, and only when there is some", () => {
  assert.equal(assistantPrompt(""), null);
  assert.equal(assistantPrompt("   "), null);
  assert.equal(assistantPrompt("  who owes fees?  "), "who owes fees?");
});
