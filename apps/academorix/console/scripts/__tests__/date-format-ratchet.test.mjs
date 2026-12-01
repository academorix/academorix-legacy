#!/usr/bin/env node
/*
 * ACA-2646 (en-GB dates): a date or time on a screen goes through the shared formatters
 * (components/dashboard/datetime.ts, re-exported by ./format): the person's date format, time format
 * and zone (spec 051 D4), in the UI locale with its region (an en-GB session reads "14 Nov 2026" and
 * "16:40", lib/format-region.ts). A screen that builds its own `Intl.DateTimeFormat` or calls
 * `toLocaleDateString` / `toLocaleTimeString` / `toLocaleString` bypasses them. Those left are
 * counted here and the count only goes down.
 *
 * Left on purpose today: weekday and month names (private sessions, marketing), zone arithmetic
 * (marketing, the venue screens), the preferences preview of each format, pure models that take the
 * locale as an argument (schedule reports, messages, trial copy, plan price, finance month labels,
 * the calendar heading), and the files other branches own (Settings, Coach Studio, the venue lane,
 * the personal journey, the notification log).
 *   node --test scripts/date-format-ratchet.test.mjs
 */
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { test } from "node:test";

const src = new URL("../../src", import.meta.url).pathname;
const SHARED = "components/dashboard/datetime.ts";
const BYPASS = /new Intl\.DateTimeFormat\(|\.toLocale(?:Date|Time)?String\(/g;
// 38 on 2026-11-28 (ACA-2646 wave 1), after the shared formatter took the region and 14 screens moved to it.
const CEILING = 38;

const files = (dir) =>
  readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) return files(p);
    return /\.tsx?$/.test(n) && !n.includes(".test.") ? [p] : [];
  });

test("screens don't format dates past the shared formatters (the count only goes down)", () => {
  const hits = files(src)
    .filter((f) => relative(src, f) !== SHARED)
    .flatMap((f) => (readFileSync(f, "utf8").match(BYPASS) ?? []).map(() => relative(src, f)));
  assert.ok(
    hits.length <= CEILING,
    `${hits.length} own date formatters (ceiling ${CEILING}): use formatDate / formatTime / formatDateTime from components/dashboard/format`,
  );
});

test("the screens moved to the shared formatters stay there", () => {
  for (const rel of [
    "routes/me-security.tsx",
    "components/onboarding/academy-journey.tsx",
    "components/onboarding/structure-step.tsx",
    "components/dashboard/security/factor-gate.tsx",
    "components/dashboard/marketing/campaign-wizard/index.tsx",
    "components/platform/activity/activity-row.tsx",
    "components/dashboard/care/message-parts.tsx",
    "components/dashboard/care/messages-view.tsx",
    "components/dashboard/assistant/assistant-panel.tsx",
  ])
    assert.doesNotMatch(readFileSync(join(src, rel), "utf8"), BYPASS, rel);
});

test("the console hands the browser's English region to the formatters", () => {
  const i18n = readFileSync(join(src, "components/i18n/i18n.tsx"), "utf8");
  assert.match(i18n, /formatRegion\(activeLocale \?\? locale, deviceLanguages\(\)\)/);
  assert.match(i18n, /region=\{region\}/);
});
