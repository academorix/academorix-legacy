import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { FEEDBACK_MAX_VISIBLE, FEEDBACK_PLACEMENT, feedbackTimeout } from "./feedback.ts";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");

// ui.md "Feedback" (ACA-2043): the same durations as Ops and the console; a failure stays.
test("the shared durations: danger stays until it is closed", () => {
  assert.equal(feedbackTimeout("success"), 4000);
  assert.equal(feedbackTimeout("info"), 4000);
  assert.equal(feedbackTimeout("warning"), 6000);
  assert.equal(feedbackTimeout("danger"), 0);
  assert.equal(feedbackTimeout("success", { hasAction: true }), 8000);
});

test("the shared region: bottom centre, three at most, mounted once", () => {
  assert.equal(FEEDBACK_PLACEMENT, "bottom");
  assert.equal(FEEDBACK_MAX_VISIBLE, 3);
  const app = read("../app.tsx");
  assert.match(app, /<NotifyRegion \/>/);
  assert.doesNotMatch(app, /Toast\.Provider/);
});

test("the toast look is the shared recipe of the theming layer, word for word", () => {
  const roles = read("../../../../packages/figentra/theming/css/roles.css");
  const start = roles.indexOf("  /* Toasts: each variant tints");
  const end = roles.indexOf("  /* Cards: children may shrink");
  assert.ok(start > 0 && end > start, "roles.css still carries the toast recipe");
  assert.ok(read("../styles.css").includes(roles.slice(start, end).trimEnd()));
});

test("no file but notify raises a HeroUI toast", () => {
  assert.doesNotMatch(read("../app.tsx"), /\btoast\.(success|danger|info|warning)\(/);
  assert.doesNotMatch(read("./notify.tsx"), /\btoast\.(success|danger|info|warning)\(/);
});
