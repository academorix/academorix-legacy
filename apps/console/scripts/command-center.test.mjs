#!/usr/bin/env node
/* Spec 056 X.5: the command registry is plain data (AI-ready) and "Frequent" counts ids only. */
import assert from "node:assert/strict";
import { test } from "node:test";

import { bumpFrequent, topFrequent } from "../src/components/platform/command-center/recents.ts";
import { commandManifest, runCommand } from "../src/components/platform/command-center/registry.ts";

const ran = [];
const commands = [
  {
    id: "athlete.edit",
    title: "Edit athlete",
    description: "Change details",
    group: "page",
    keywords: ["amira"],
    icon: { not: "serialisable" },
    shortcut: { mod: true, key: "E" },
    run: () => ran.push("athlete.edit"),
  },
  { id: "nav.finance", title: "Finance", group: "navigate", run: () => ran.push("nav.finance") },
];

test("the manifest is serialisable data: no icon, no function", () => {
  const manifest = commandManifest(commands);
  assert.deepEqual(JSON.parse(JSON.stringify(manifest)), [
    {
      id: "athlete.edit",
      title: "Edit athlete",
      description: "Change details",
      group: "page",
      keywords: ["amira"],
      shortcut: "Mod+E",
    },
    { id: "nav.finance", title: "Finance", group: "navigate", keywords: [] },
  ]);
});

test("runCommand runs by id and says when a command is not available", () => {
  assert.equal(runCommand(commands, "nav.finance"), true);
  assert.deepEqual(ran, ["nav.finance"]);
  assert.equal(runCommand(commands, "athlete.transfer"), false);
  assert.deepEqual(ran, ["nav.finance"]);
});

test("frequent counts ids, keeps the most used, and lists those run at least twice", () => {
  let counts = {};
  for (const id of ["nav.finance", "nav.athletes", "nav.finance", "nav.finance", "nav.athletes"])
    counts = bumpFrequent(counts, id);
  assert.deepEqual(counts, { "nav.finance": 3, "nav.athletes": 2 });
  assert.deepEqual(topFrequent(counts, 5), ["nav.finance", "nav.athletes"]);
  assert.deepEqual(topFrequent(counts, 1), ["nav.finance"]);
  assert.deepEqual(topFrequent(bumpFrequent({}, "once"), 5), []);
  let many = {};
  for (let i = 0; i < 80; i++) many = bumpFrequent(many, `id.${i}`);
  assert.equal(Object.keys(many).length, 60);
});
