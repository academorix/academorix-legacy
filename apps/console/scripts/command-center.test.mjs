#!/usr/bin/env node
/* Spec 056 X.5: the command registry is plain data (AI-ready) and "Frequent" counts ids only. */
import assert from "node:assert/strict";
import { test } from "node:test";

import { bumpFrequent, topFrequent } from "../src/components/platform/command-center/recents.ts";
import { commandManifest, runCommand } from "../src/components/platform/command-center/registry.ts";
import { parseQuery } from "../src/components/platform/command-center/query.ts";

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

test("parseQuery parses @staff jo", () => {
  const result = parseQuery("@staff jo");
  assert.deepEqual(result, { kind: "staff", term: "jo" });
});

test("a partial prefix @ath matches athlete", () => {
  const result = parseQuery("@ath");
  assert.deepEqual(result, { kind: "athlete", term: "" });
});

test("@doc and @document both mean document", () => {
  assert.deepEqual(parseQuery("@doc test"), { kind: "document", term: "test" });
  assert.deepEqual(parseQuery("@document test"), { kind: "document", term: "test" });
});

test("an unknown @word is plain text", () => {
  const result = parseQuery("@unknown search");
  assert.deepEqual(result, { kind: null, term: "@unknown search" });
});

test("no prefix returns the trimmed term", () => {
  const result = parseQuery("  plain search  ");
  assert.deepEqual(result, { kind: null, term: "plain search" });
});

test("@s alone is ambiguous and plain text", () => {
  const result = parseQuery("@s");
  assert.deepEqual(result, { kind: null, term: "@s" });
});

test("@se narrows to sessions, @st to staff, @lead to leads (row 2.69)", () => {
  assert.deepEqual(parseQuery("@se u10"), { kind: "session", term: "u10" });
  assert.deepEqual(parseQuery("@st jo"), { kind: "staff", term: "jo" });
  assert.deepEqual(parseQuery("@lead lina"), { kind: "lead", term: "lina" });
});
