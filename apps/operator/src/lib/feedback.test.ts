import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { FEEDBACK_MAX_VISIBLE, FEEDBACK_PLACEMENT, feedbackTimeout } from "./feedback.ts";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");

// docs/standards/ui.md 5g.8: success and info 4 s, warning 6 s, danger until closed.
test("the shared durations: danger stays, an action gives time to press it", () => {
  assert.equal(feedbackTimeout("success"), 4000);
  assert.equal(feedbackTimeout("info"), 4000);
  assert.equal(feedbackTimeout("warning"), 6000);
  assert.equal(feedbackTimeout("danger"), 0);
  assert.equal(feedbackTimeout("danger", { hasAction: true }), 0);
  assert.equal(feedbackTimeout("success", { hasAction: true }), 8000);
});

test("the shared region: bottom centre, three at most", () => {
  assert.equal(FEEDBACK_PLACEMENT, "bottom");
  assert.equal(FEEDBACK_MAX_VISIBLE, 3);
  assert.match(read("../app.tsx"), /<NotifyRegion \/>/);
  assert.doesNotMatch(read("../app.tsx"), /Toast\.Provider/);
});

test("the shared look comes from the theming layer", () => {
  assert.match(read("../styles.css"), /@import "@academorix\/theming\/roles\.css";/);
});

test("no screen raises a HeroUI toast directly", () => {
  const files = [
    "../app.tsx",
    "../components/module-flags.tsx",
    "../screens/calculator.tsx",
    "../screens/website/ui.tsx",
  ];
  for (const f of files)
    assert.doesNotMatch(read(f), /\btoast\.(success|danger|info|warning)\(/, f);
});
