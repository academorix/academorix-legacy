import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

/*
 * React lint in the journey runner (set-state-in-effect, refs, purity):
 *  - resuming a journey set the step from an effect, so the first render with a cached run showed
 *    nothing first; it is a guarded set while rendering: only with no step on screen and the run
 *    known, so it runs once (the set makes the guard false), including on the first render;
 *  - the time the journey opened was a ref read while rendering; it is read once in a state
 *    initialiser, and the completion event uses it for its duration bucket as before.
 */
const src = readFileSync(
  new URL("../../src/components/onboarding/journey-runner.tsx", import.meta.url),
  "utf8",
);

test("the journey resumes while rendering, guarded so it runs once", () => {
  assert.match(
    src,
    /if \(!view && j\.run\) \{\s*const at = resumeStep\(j\.run, lastStepOf\(j\.run\)\);/,
  );
  assert.doesNotMatch(src, /useEffect\(\(\) => \{\s*if \(view \|\| !j\.run\) return;/);
});

test("the opening time is read once in a state initialiser, never a ref", () => {
  assert.match(src, /const \[started\] = useState\(\(\) => Date\.now\(\)\);/);
  assert.doesNotMatch(src, /started\.current/);
  assert.match(src, /const startedAt = run\.status !== "not_started" \? started : null;/);
});
