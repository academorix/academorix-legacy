/**
 * Guardrail (HARDCODED-SCAN-PLAN move 8): the days the delete-account page states are the registry's
 * default for `retention.account.deletionGraceDays` (`RETENTION_WINDOWS`, @academorix/domain), not a
 * number typed into the text. The Arabic and Russian texts are keyed by the English sentence, so when
 * the default changes the English changes and these tests fail until the translations are redone.
 *
 * Run: `pnpm --filter @academorix/landing test`.
 */
import assert from "node:assert/strict";
import { test } from "node:test";

import "../../../../../packages/academorix/cli/src/core/scripts/structure/ts-resolve.script.mjs";

const C = "../../src/constants/marketing/content";
const { LOCAL_DOCS } = await import(`${C}/local.constant.ts`);
const { AR } = await import(`${C}/ar/index.ts`);
const { RU } = await import(`${C}/ru/index.ts`);
const { RETENTION_WINDOWS } = await import("@academorix/domain");

const days = RETENTION_WINDOWS["retention.account.deletionGraceDays"].default;
const SENTENCES = [
  `Sign-in stops at once. We erase your account data ${days} days later.`,
  `When you ask, we end all your sessions and refuse new sign-ins. ${days} days later we erase your account data:`,
];
const english = JSON.stringify(LOCAL_DOCS);

test("the delete-account page states the registry's number of days", () => {
  for (const s of SENTENCES) assert.ok(english.includes(JSON.stringify(s).slice(1, -1)), s);
});

test("the Arabic and Russian pages carry a text for each of those sentences", () => {
  for (const [name, dict] of [
    ["ar", AR],
    ["ru", RU],
  ]) {
    const all = JSON.stringify(dict);
    for (const s of SENTENCES)
      assert.ok(all.includes(JSON.stringify(s).slice(1, -1)), `${name}: ${s}`);
  }
});
