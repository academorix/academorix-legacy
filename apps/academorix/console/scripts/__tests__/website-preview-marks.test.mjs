#!/usr/bin/env node
/*
 * The co-editing mark in the preview (lead decision A3; canvas EditorCoedit "Dalia is editing this
 * section"): the console's additional `editing` message carries, per section, the first member's
 * cast character (a cast id picked from their PUBLIC id; a person never gets initials, ui.md
 * entry J) and the sentence only. Pure part of `website-model.ts`; wiring read from
 * preview-frame.tsx.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import {
  PREVIEW_MARKS_MAX,
  previewEditingMarks,
} from "../../src/components/website/website-model.ts";

const say = (names, more, count) =>
  more > 0
    ? `${names} and ${more} more are editing this section`
    : `${names} ${count > 1 ? "are" : "is"} editing this section`;
// The model takes the cast rule as a parameter (the console passes `defaultCastId`): a stand-in
// that shows which id it was given, so the tests prove the PUBLIC id is what picks the face.
const castOf = (publicId) => `char-of-${publicId.replace(/[^a-z0-9]/g, "")}`;

test("one mark per section, first names, members counted once", () => {
  const marks = previewEditingMarks(
    [
      { userId: "usr_a", name: "Dalia Ghanem", selection: ["hero-1"] },
      { userId: "usr_a", name: "Dalia Ghanem", selection: ["hero-1"] },
      { userId: "usr_b", name: "Sara Nasser", selection: ["hero-1", "cta-2"] },
    ],
    say,
    castOf,
  );
  assert.deepEqual(marks, [
    { sectionId: "hero-1", cast: "char-of-usra", label: "Dalia, Sara are editing this section" },
    { sectionId: "cta-2", cast: "char-of-usrb", label: "Sara is editing this section" },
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
    castOf,
  );
  assert.equal(marks.length, 1);
  assert.equal(marks[0].label, "Dalia, Sara and 1 more are editing this section");
  assert.deepEqual(Object.keys(marks[0]).sort(), ["cast", "label", "sectionId"]);
});

test("at most the cap, and no peers clears", () => {
  const many = Array.from({ length: 30 }, (_, i) => ({
    userId: `u${i}`,
    name: "Dalia Ghanem",
    selection: [`sec-${i}`],
  }));
  assert.equal(previewEditingMarks(many, say, castOf).length, PREVIEW_MARKS_MAX);
  assert.deepEqual(previewEditingMarks([], say, castOf), []);
});

test("the preview frame sends the marks to the one origin, only on the shared draft", () => {
  const src = readFileSync(
    new URL("../../src/components/website/preview-frame.tsx", import.meta.url),
    "utf8",
  );
  assert.match(src, /type: "editing"/);
  assert.match(src, /useCoeditPeers\(\)/);
  assert.match(src, /postMessage\(msg, origin\)/);
  // The face comes from the member's public id through the one shared rule, never from letters.
  assert.match(src, /import \{ defaultCastId \} from "@academorix\/ui\/web";/);
  assert.doesNotMatch(src, /initialsOf/);
});

test("a mark never carries letters, a name or the member's id", () => {
  const [mark] = previewEditingMarks(
    [{ userId: "usr_9f2", name: "Dalia Ghanem", selection: ["hero-1"] }],
    say,
    castOf,
  );
  assert.equal(mark.cast, "char-of-usr9f2");
  const wire = JSON.stringify(mark);
  assert.doesNotMatch(wire, /usr_9f2|Ghanem|"DG"|initials/);
});
