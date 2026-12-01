/*
 * `src/components/land/sections/ai/scroll-journey.tsx` numbered its blocks of words with a `text++`
 * counter reassigned while rendering (oxlint react/immutability). `text-index.ts` now computes the
 * same numbers up front. Proved against the old counter and the keyframes' own numbering, and the
 * chapter event keeps its type for the product bar's listener.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { textIndexes } from "../../src/components/land/sections/ai/text-index.ts";

/** The old render: intro takes 0, then each chapter's block, then each of its steps, in order. */
function oldCounter(stepCounts) {
  let text = 0;
  const intro = text++;
  const chapter = [];
  const steps = [];
  stepCounts.forEach((n) => {
    chapter.push(text++);
    const own = [];
    for (let s = 0; s < n; s++) own.push(text++);
    steps.push(own);
  });
  return { intro, chapter, steps };
}
/** The keyframes' numbering (useMemo `keys` in scroll-journey.tsx). */
function keyNumbers(stepCounts) {
  let text = 1;
  const chapter = [];
  const steps = [];
  stepCounts.forEach((n) => {
    chapter.push(text++);
    const own = [];
    for (let s = 0; s < n; s++) own.push(text++);
    steps.push(own);
  });
  return { chapter, steps };
}

test("textIndexes matches the old render-time counter and the keyframes", () => {
  for (const counts of [[], [1], [3, 3, 2, 4, 3], [0, 2, 0], [2, 2, 2, 2, 2, 2]]) {
    const old = oldCounter(counts);
    const now = textIndexes(counts);
    assert.deepEqual(now.chapter, old.chapter);
    assert.deepEqual(now.steps, old.steps);
    assert.equal(old.intro, 0);
    assert.deepEqual(now, keyNumbers(counts));
  }
});

test("scroll-journey.tsx uses the indexes, no counter, and the chapter event is still an Event", () => {
  const web = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
  const src = readFileSync(
    resolve(web, "src", "components", "land", "sections", "ai", "scroll-journey.tsx"),
    "utf8",
  );
  assert.doesNotMatch(src, /text\+\+ \?/);
  assert.doesNotMatch(src, /\n\s+let text = 0;/);
  assert.match(src, /activeKey\.text === 0 \?/);
  assert.match(src, /activeKey\.text === textAt\.chapter\[c\]/);
  assert.match(src, /activeKey\.text === textAt\.steps\[c\]\?\.\[s\]/);
  assert.match(src, /new CustomEvent\("land:journey-chapter", \{ detail: chapterAnchor \}\)/);
  // the listener takes no argument, so the event's detail is ignored there
  const bar = readFileSync(
    resolve(web, "src", "components", "land", "shell", "product-bar-client.tsx"),
    "utf8",
  );
  assert.match(bar, /const onScroll = \(\) => \{/);
});
