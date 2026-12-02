#!/usr/bin/env node
/*
 * The console's feedback family (apps/academorix/docs/src/internal/standards/ui.md 5g.8 "Feedback", ACA-1686): toast durations,
 * the region (bottom, three at most), the role per status (only danger is an alert), the six statuses
 * with an icon and a word each, the toast look (soft tint, one edge, no bar) and the desktop app's
 * "update ready" toast, which waits for the restart (timeout 0).
 *
 *   node --test scripts/*.test.mjs    (= `pnpm --filter @academorix/console test`; run-node-tests.mjs
 *   collects every scripts/*.test.mjs)
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import {
  FEEDBACK_STATUSES,
  NOTICE_STATUS,
  TOAST_MAX_VISIBLE,
  TOAST_MS,
  TOAST_PLACEMENT,
  feedbackRole,
  noticeRole,
  toastTimeout,
} from "../../src/components/platform/feedback-rules.ts";
import {
  FEEDBACK_MAX_VISIBLE,
  FEEDBACK_MS,
} from "../../../../../packages/platform/ui/src/core/feedback.ts";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
const notify = read("../../../../../packages/platform/web-ui/src/core/feedback/notify.ts");
const notice = read("../../../../../packages/platform/web-ui/src/core/feedback/notice.tsx");
const providers = read("../../src/app/providers.tsx");
const sharedNotify = read("../../../../../packages/platform/ui/src/core/web/notify.tsx");
const desktopMenu = read("../../src/components/dashboard/desktop-menu.tsx");
const lookRules = read(
  "../../../../../packages/figentra/theming/src/core/build/console-look.plugin.ts",
);
const roles = read("../../../../../packages/figentra/theming/assets/css/roles.css");
const en = JSON.parse(read("../../../../../packages/figentra/i18n/assets/lang/en.json"));
const ar = JSON.parse(read("../../../../../packages/figentra/i18n/assets/lang/ar.json"));
const ru = JSON.parse(read("../../../../../packages/figentra/i18n/assets/lang/ru.json"));

describe("toast durations", () => {
  it("success and info stay 4 s, warning 6 s", () => {
    assert.equal(TOAST_MS.success, 4000);
    assert.equal(TOAST_MS.info, 4000);
    assert.equal(TOAST_MS.warning, 6000);
    assert.equal(toastTimeout("success"), 4000);
    assert.equal(toastTimeout("info"), 4000);
    assert.equal(toastTimeout("warning"), 6000);
  });

  it("the console's defaults are the shared feedback defaults", () => {
    assert.deepEqual({ ...TOAST_MS }, { ...FEEDBACK_MS });
  });

  it("danger stays until it is closed (timeout 0)", () => {
    assert.equal(toastTimeout("danger"), 0);
    assert.ok(!("danger" in TOAST_MS), "danger is never a duration");
  });

  it("the caller's own timeout wins", () => {
    assert.equal(toastTimeout("info", { timeout: 0 }), 0);
    assert.equal(toastTimeout("success", { timeout: 2500 }), 2500);
  });

  it("notify takes every timeout from the rules", () => {
    assert.match(notify, /from "\.\/feedback-rules"/);
    assert.match(notify, /toastTimeout\(/);
    assert.doesNotMatch(notify, /\b(?:4000|6000)\b/, "no duration is written in notify.ts");
  });

  it("the desktop app's update toast waits for the restart (timeout 0)", () => {
    const at = desktopMenu.indexOf("onUpdate:");
    assert.ok(at > 0, "desktop-menu.tsx shows a toast when an update is ready");
    // The handler up to the next listener (or the end of listenShell's options).
    const update = desktopMenu.slice(at, desktopMenu.indexOf("\n      }),", at));
    assert.match(update, /notify\.info\(/);
    assert.match(update, /timeout: 0,/);
  });
});

describe("the toast region", () => {
  it("sits at the bottom and shows at most three toasts", () => {
    assert.equal(TOAST_PLACEMENT, "bottom");
    assert.equal(TOAST_MAX_VISIBLE, 3);
    // The region is the shared one (ACA-2041): `NotifyRegion` of @academorix/ui/web.
    assert.equal(providers.match(/<NotifyRegion\b[^>]*\/>/g)?.length, 1, "one NotifyRegion");
    assert.doesNotMatch(providers, /Toast\.Provider/);
    assert.equal(FEEDBACK_MAX_VISIBLE.web, TOAST_MAX_VISIBLE);
    assert.match(sharedNotify, /maxVisibleToasts=\{NOTIFY_MAX_VISIBLE\}/);
    assert.match(sharedNotify, new RegExp(`placement="${TOAST_PLACEMENT}"`));
  });
});

describe("statuses and roles", () => {
  it("there are six statuses", () => {
    assert.deepEqual([...FEEDBACK_STATUSES].sort(), [
      "ai",
      "danger",
      "loading",
      "neutral",
      "success",
      "warning",
    ]);
  });

  it("only danger is role=alert; every other status is role=status", () => {
    for (const s of FEEDBACK_STATUSES)
      assert.equal(feedbackRole(s), s === "danger" ? "alert" : "status", s);
    for (const kind of Object.keys(NOTICE_STATUS))
      assert.equal(noticeRole(kind), kind === "danger" ? "alert" : "status", kind);
  });

  it("every notice kind maps to one of the six statuses, and each status has a kind", () => {
    const used = new Set(Object.values(NOTICE_STATUS));
    for (const s of FEEDBACK_STATUSES) assert.ok(used.has(s), `no notice kind shows ${s}`);
  });

  it("Notice takes its default role from the rules", () => {
    assert.match(notice, /role=\{role \?\? noticeRole\(kind\)\}/);
  });

  it("each notice kind has an icon (loading: a spinner) and a word in en, ar and ru", () => {
    for (const kind of Object.keys(NOTICE_STATUS)) {
      const entry = notice.match(
        new RegExp(`\\n  ${kind}: \\{ icon: (\\w+)|\\n  ${kind}: \\{\\n    icon: (\\w+)`),
      );
      assert.ok(entry, `NOTICE_KINDS has ${kind}`);
      const icon = entry[1] ?? entry[2];
      if (kind === "loading") assert.equal(icon, "null");
      else assert.notEqual(icon, "null", `${kind} has an icon`);
      for (const [lang, catalog] of [
        ["en", en],
        ["ar", ar],
        ["ru", ru],
      ])
        assert.ok(catalog[`console.notice.word.${kind}`], `${lang} names ${kind}`);
    }
    assert.match(notice, /<Spinner aria-hidden/);
    assert.match(notice, /t\(`console\.notice\.word\.\$\{kind\}`\)/);
  });

  it("the tip is a light bulb; the sparkle belongs to Academorix AI only", () => {
    assert.match(notice, /\n  tip: \{ icon: Bulb,/);
    assert.match(notice, /\n  ai: \{ icon: Sparkles,/);
    assert.doesNotMatch(notice, /bg-accent-soft/, "info and the tip are neutral, never lime");
  });
});

describe("the toast look: soft tint, one edge, no bar", () => {
  const block = lookRules.match(/const TOAST_RULES = `([\s\S]*?)`;/);

  it("no status draws a bar on one side", () => {
    assert.ok(block, "console-look.ts has the toast rules");
    assert.doesNotMatch(block[1], /border-inline-start-width:\s*(?!1px)/);
    assert.doesNotMatch(roles, /\.toast--\w+[^{]*\{[^}]*border-inline-start-width:\s*4px/);
  });

  it("info (HeroUI's accent toast) is neutral, never lime", () => {
    assert.doesNotMatch(block[1], /--accent-soft/);
  });

  it("success, warning and danger tint the card with their soft pair and a fine edge", () => {
    for (const tone of ["success", "warning", "danger"]) {
      assert.match(block[1], new RegExp(`--toast-soft: var\\(--${tone}-soft\\)`));
      assert.match(
        block[1],
        new RegExp(`--toast-edge: color-mix\\(in oklch, var\\(--${tone}-soft-foreground\\)`),
      );
    }
    // The generated layer (css/roles.css, `build:tokens`) carries the same rules.
    assert.match(roles, /--toast-edge: color-mix\(in oklch, var\(--danger-soft-foreground\) 30%/);
  });
});
