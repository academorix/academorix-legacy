import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { FEEDBACK_MAX_VISIBLE, FEEDBACK_PLACEMENT, feedbackTimeout } from "../feedback.function.ts";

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
  const app = read("../../app.tsx");
  assert.match(app, /<NotifyRegion \/>/);
  assert.doesNotMatch(app, /Toast\.Provider/);
});

test("the toast look is the shared recipe of the theming layer, imported, not copied", () => {
  const roles = read("../../../../../../packages/figentra/theming/assets/css/roles.css");
  assert.ok(
    roles.includes("  /* Toasts: each variant tints"),
    "roles.css still carries the toast recipe",
  );
  const styles = read("../../styles/styles.css");
  // ACA-1021: Oversight takes the theme layer whole, after theme.css, like the console and Ops.
  const theme = styles.indexOf('@import "@academorix/theming/theme.css";');
  const layer = ["roles.css", "controls.css", "controls-rows.css", "surfaces.css"].map((file) =>
    styles.indexOf(`@import "@academorix/theming/${file}";`),
  );
  assert.ok(theme >= 0 && layer.every((at, n) => at > (n === 0 ? theme : layer[n - 1]!)));
  assert.doesNotMatch(styles, /\.toast--success \{/, "no private copy of the toast recipe");
});

test("no file but notify raises a HeroUI toast", () => {
  assert.doesNotMatch(read("../../app.tsx"), /\btoast\.(success|danger|info|warning)\(/);
  assert.doesNotMatch(
    read("../../components/notify/notify.tsx"),
    /\btoast\.(success|danger|info|warning)\(/,
  );
});
