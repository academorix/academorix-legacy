import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import {
  configureFeedback,
  DEFAULT_FEEDBACK_SETTINGS,
  FEEDBACK_MAX_VISIBLE,
  FEEDBACK_PLACEMENT,
  feedbackSettingsFrom,
  feedbackTimeout,
} from "./feedback.ts";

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

// ui.md "Feedback": the toast times are settings (Ops' platform defaults and the person's switch).
test("the settings are read and clamped: a bad row falls back to the default", () => {
  const s = feedbackSettingsFrom([
    { key: "ui.feedback.toastMs.success", value: 6000 },
    { key: "ui.feedback.toastMs.info", value: 500 },
    { key: "ui.feedback.toastMs.warning", value: 99999 },
    { key: "ui.feedback.toastMs.withAction", value: 4500.5 },
    { key: "accessibility.keepMessagesLonger", value: "true" },
  ]);
  assert.deepEqual(s.ms, { success: 6000, info: 4000, warning: 6000, withAction: 8000 });
  assert.equal(s.scale, 1);
  assert.deepEqual(feedbackSettingsFrom(undefined), DEFAULT_FEEDBACK_SETTINGS);
  assert.equal(
    feedbackSettingsFrom([{ key: "accessibility.keepMessagesLonger", value: true }]).scale,
    2,
  );
});

test("the live settings change the times; danger still stays", () => {
  configureFeedback(
    feedbackSettingsFrom([
      { key: "ui.feedback.toastMs.success", value: 5000 },
      { key: "accessibility.keepMessagesLonger", value: true },
    ]),
  );
  try {
    assert.equal(feedbackTimeout("success"), 10000);
    assert.equal(feedbackTimeout("warning"), 12000);
    assert.equal(feedbackTimeout("danger"), 0);
  } finally {
    configureFeedback(DEFAULT_FEEDBACK_SETTINGS);
  }
  assert.equal(feedbackTimeout("success"), 4000);
});

test("the signed-in Ops shell mounts the bridge that hands notify its live settings", () => {
  assert.match(read("../app.tsx"), /<FeedbackSettingsBridge \/>/);
  const bridge = read("../components/feedback-settings.tsx");
  assert.match(bridge, /useEffectiveSettings\("user"\)/);
  assert.doesNotMatch(bridge, /useEffectiveSettings\("platform"\)/);
  assert.match(bridge, /configureFeedback\(settings\)/);
});
