#!/usr/bin/env node
/*
 * The co-editing mark in the preview (lead decision A3; canvas EditorCoedit "Dalia is editing this
 * section"): the console's additional `editing` message carries, per section, initials and the
 * sentence only. Pure part of `website-model.ts`; wiring read from preview-frame.tsx.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { PREVIEW_MARKS_MAX, previewEditingMarks } from "../src/components/website/website-model.ts";

const say = (names, more, count) =>
  more > 0
    ? `${names} and ${more} more are editing this section`
    : `${names} ${count > 1 ? "are" : "is"} editing this section`;
const ini = (name) =>
  name
    .split(/\s+/)
    .map((w) => w[0] ?? "")
    .join("")
    .slice(0, 2)
    .toUpperCase();

test("one mark per section, first names, members counted once", () => {
  const marks = previewEditingMarks(
    [
      { userId: "usr_a", name: "Dalia Ghanem", selection: ["hero-1"] },
      { userId: "usr_a", name: "Dalia Ghanem", selection: ["hero-1"] },
      { userId: "usr_b", name: "Sara Nasser", selection: ["hero-1", "cta-2"] },
    ],
    say,
    ini,
  );
  assert.deepEqual(marks, [
    { sectionId: "hero-1", initials: "DG", label: "Dalia, Sara are editing this section" },
    { sectionId: "cta-2", initials: "SN", label: "Sara is editing this section" },
  ]);
});

test("more than two on a section say how many more; ids that are not ids never travel", () => {
  const marks = previewEditingMarks(
    [
      { userId: "1", name: "Dalia Ghanem", selection: ["hero-1", "<img>"] },
      { userId: "2", name: "Sara Nasser", selection: ["hero-1"] },
      { userId: "3", name: "Omar Haddad", selection: ["hero-1"] },
    ],
    say,
    ini,
  );
  assert.equal(marks.length, 1);
  assert.equal(marks[0].label, "Dalia, Sara and 1 more are editing this section");
  assert.deepEqual(Object.keys(marks[0]).sort(), ["initials", "label", "sectionId"]);
});

test("at most the cap, and no peers clears", () => {
  const many = Array.from({ length: 30 }, (_, i) => ({
    userId: `u${i}`,
    name: "Dalia Ghanem",
    selection: [`sec-${i}`],
  }));
  assert.equal(previewEditingMarks(many, say, ini).length, PREVIEW_MARKS_MAX);
  assert.deepEqual(previewEditingMarks([], say, ini), []);
});

test("the preview frame sends the marks to the one origin, only on the shared draft", () => {
  const src = readFileSync(
    new URL("../src/components/website/preview-frame.tsx", import.meta.url),
    "utf8",
  );
  assert.match(src, /type: "editing"/);
  assert.match(src, /useCoeditPeers\(\)/);
  assert.match(src, /postMessage\(msg, origin\)/);
});
