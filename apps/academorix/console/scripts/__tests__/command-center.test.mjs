#!/usr/bin/env node
/* Spec 056 X.5: the command registry is plain data (AI-ready) and "Frequent" counts ids only. */
import assert from "node:assert/strict";
import { test } from "node:test";

import {
  bumpFrequent,
  parseRecents,
  storableRecents,
  pushRecentItem,
  stillOpenable,
  topFrequent,
} from "../../src/components/platform/command-center/recents.ts";
import { groupHits, searchHref } from "../../src/components/platform/search-results/hit-model.ts";
import { splitMarks } from "../../src/components/platform/search-results/highlight-model.ts";
import {
  commandManifest,
  runCommand,
} from "../../src/components/platform/command-center/registry.ts";
import { parseQuery } from "../../src/components/platform/command-center/query.ts";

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

test("Recent keeps the last eight pages and records, newest first, no repeats", () => {
  let list = [];
  for (let i = 0; i < 10; i++) list = pushRecentItem(list, { page: `p${i}` });
  assert.equal(list.length, 8);
  assert.deepEqual(list[0], { page: "p9" });
  const rec = { href: "/people/athletes/ath_1", label: "Amira", kind: "athlete" };
  list = pushRecentItem(pushRecentItem(list, { record: rec }), { page: "p9" });
  assert.deepEqual(list[0], { page: "p9" });
  assert.deepEqual(list[1], { record: rec });
  assert.equal(list.filter((x) => "page" in x && x.page === "p9").length, 1);
});

test("Recent reads the older page-id format and drops anything malformed", () => {
  assert.deepEqual(
    parseRecents([
      "athletes",
      { page: "teams" },
      { record: { href: "//evil", label: "x", kind: "a" } },
      7,
    ]),
    [{ page: "athletes" }, { page: "teams" }],
  );
  assert.deepEqual(parseRecents("nope"), []);
});

test("Recent never stores a record's words; it shows a record only while this tab knows them", () => {
  const rec = { href: "/people/athletes/a1", label: "Sam Khan", kind: "athlete" };
  const stored = storableRecents([{ page: "athletes" }, { record: rec }]);
  assert.deepEqual(stored, [
    { page: "athletes" },
    { record: { href: "/people/athletes/a1", kind: "athlete" } },
  ]);
  assert.ok(!JSON.stringify(stored).includes("Sam"));
  // After a reload (no words in memory) the record is left out; words an older version stored are ignored.
  assert.deepEqual(parseRecents([...stored, { record: rec }]), [{ page: "athletes" }]);
  assert.deepEqual(
    parseRecents(stored, (href) => (href === rec.href ? rec.label : undefined)),
    [{ page: "athletes" }, { record: rec }],
  );
});

test("Recent lists only what the person may still open", () => {
  const list = [
    { page: "athletes" },
    { page: "gone" },
    { record: { href: "/finance/invoices?q=A", label: "A", kind: "invoice" } },
    { record: { href: "/people/staff/s1", label: "S", kind: "staff" } },
  ];
  const kept = stillOpenable(
    list,
    (href) => href !== "/finance/invoices",
    (id) => id === "athletes",
  );
  assert.deepEqual(kept, [list[0], list[3]]);
});

test("matched words are marked, any order, accents and case ignored, text kept whole", () => {
  const parts = splitMarks("Amira Al Zahra", "zahra amir");
  assert.equal(parts.map((p) => p.text).join(""), "Amira Al Zahra");
  assert.deepEqual(
    parts.filter((p) => p.mark).map((p) => p.text),
    ["Amir", "Zahra"],
  );
  assert.deepEqual(splitMarks("José", "jose"), [{ text: "José", mark: true }]);
  assert.deepEqual(splitMarks("Nothing", "xyz"), [{ text: "Nothing", mark: false }]);
  assert.deepEqual(splitMarks("Anything", ""), [{ text: "Anything", mark: false }]);
});

test("results group by kind in a fixed order, server order kept inside a group", () => {
  const hits = [
    { kind: "invoice", id: "i1" },
    { kind: "athlete", id: "a1" },
    { kind: "team", id: "t1" },
    { kind: "athlete", id: "a2" },
  ];
  const groups = groupHits(hits);
  assert.deepEqual(
    groups.map((g) => g.kind),
    ["athlete", "team", "invoice"],
  );
  assert.deepEqual(
    groups[0].hits.map((h) => h.id),
    ["a1", "a2"],
  );
});

test("the results address carries the words and a kind, nothing else", () => {
  assert.equal(searchHref("  amira  "), "/search?q=amira");
  assert.equal(searchHref("amira", "athlete"), "/search?q=amira&kind=athlete");
  assert.equal(searchHref(""), "/search");
});
