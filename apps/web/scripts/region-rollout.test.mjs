/**
 * Guardrail (ACA-2318): a data region that is not live yet shows its opening date, from one constant
 * (`lib/marketing/regions/rollout.ts`), never a typed "Planned", "Coming" or "Target: <month>".
 *
 * What this test holds:
 *   1. The dates: the UAE opens 15 days after the public launch, Saudi Arabia 15 days later, the EU
 *      15 days after that; with no launch date every token reads "date to be announced".
 *   2. The words, in English, Arabic and Russian: a chip phrase, an in-sentence phrase, lower case
 *      inside a sentence, Latin digits.
 *   3. The launch date, once set, is a real `YYYY-MM-DD` and leaves the DPA's 14 days' notice before
 *      the UAE move (DPA v1.0 §8).
 *
 * Run: `pnpm --filter @academorix/web test`.
 */
import assert from "node:assert/strict";
import { test } from "node:test";

import "../../../tools/scripts/ts-resolve.mjs";

const {
  PUBLIC_LAUNCH_DATE,
  ROLLOUT_GAP_DAYS,
  ROLLOUT_ORDER,
  opensOn,
  resolveRollout,
  resolveRolloutText,
} = await import("../lib/marketing/regions/rollout.ts");

const LAUNCH = "2026-12-01";

/* ------------------------------------------------------------------------------- the dates */

test("each region opens 15 days after the one before it, the UAE 15 days after launch", () => {
  assert.equal(ROLLOUT_GAP_DAYS, 15);
  assert.deepEqual([...ROLLOUT_ORDER], ["uae", "ksa", "eu"]);
  assert.equal(opensOn("uae", LAUNCH), "2026-12-16");
  assert.equal(opensOn("ksa", LAUNCH), "2026-12-31");
  assert.equal(opensOn("eu", LAUNCH), "2027-01-15");
  // across a month and a leap day
  assert.equal(opensOn("uae", "2028-02-20"), "2028-03-06");
  for (const r of ROLLOUT_ORDER) assert.equal(opensOn(r, null), null);
  assert.throws(() => opensOn("uae", "1 Dec 2026"), /YYYY-MM-DD/);
});

test("the launch date is unset, or a real date that leaves the DPA's 14 days' notice", () => {
  if (PUBLIC_LAUNCH_DATE === null) return;
  assert.match(PUBLIC_LAUNCH_DATE, /^\d{4}-\d{2}-\d{2}$/);
  const launch = Date.parse(`${PUBLIC_LAUNCH_DATE}T00:00:00Z`);
  assert.ok(Number.isFinite(launch), `not a date: ${PUBLIC_LAUNCH_DATE}`);
  const uae = Date.parse(`${opensOn("uae")}T00:00:00Z`);
  assert.ok((uae - launch) / 86_400_000 >= 14, "the UAE move needs at least 14 days' notice");
});

/* ------------------------------------------------------------------------------- the words */

test("no launch date: every token reads 'date to be announced', in each language", () => {
  const t = (s, l) => resolveRolloutText(s, l, null);
  assert.equal(t("{{opens:uae}}", "en"), "Date to be announced");
  assert.equal(
    t("UAE · me-central-1 · {{opens:uae}}", "en"),
    "UAE · me-central-1 · date to be announced",
  );
  assert.equal(t("moving {{opensOn:uae}}.", "en"), "moving on a date to be announced.");
  assert.equal(t("{{opens:ksa}}", "ar"), "يُعلَن الموعد لاحقًا");
  assert.equal(t("{{opens:eu}}", "ru"), "Дата будет объявлена");
  assert.equal(
    t("Регион данных в ЕС, {{opens:eu}}", "ru"),
    "Регион данных в ЕС, дата будет объявлена",
  );
  // a language without its own words reads the English
  assert.equal(t("{{opens:uae}}", "de"), "Date to be announced");
  for (const l of ["en", "ar", "ru"])
    for (const s of ["{{opens:uae}}", "x {{opensOn:eu}}"])
      assert.doesNotMatch(t(s, l), /Coming|Planned|\{\{/i);
});

test("with a launch date: day, short month and year, Latin digits", () => {
  const t = (s, l) => resolveRolloutText(s, l, LAUNCH);
  assert.equal(t("{{opens:uae}}", "en"), "Opens 16 Dec 2026");
  assert.equal(
    t("Saudi Arabia data region, {{opens:ksa}}", "en"),
    "Saudi Arabia data region, opens 31 Dec 2026",
  );
  assert.equal(t("moving to the UAE {{opensOn:uae}}.", "en"), "moving to the UAE on 16 Dec 2026.");
  assert.equal(t("Opens {{opensOn:eu}}", "en"), "Opens on 15 Jan 2027");
  for (const l of ["ar", "ru"]) {
    const out = t("{{opens:uae}} {{opensOn:eu}}", l);
    assert.match(out, /16/);
    assert.match(out, /2027/);
    assert.doesNotMatch(out, /[٠-٩]/, `${l}: Latin digits only`);
  }
});

test("resolveRollout fills nested strings and keeps untouched objects as they are", () => {
  const plain = { a: "no token", b: ["x"] };
  assert.equal(resolveRollout(plain, "en", null), plain);
  const doc = { a: "no token", list: [{ chip: "{{opens:ksa}}" }, "y"] };
  const out = resolveRollout(doc, "en", LAUNCH);
  assert.notEqual(out, doc);
  assert.equal(out.a, doc.a);
  assert.equal(out.list[0].chip, "Opens 31 Dec 2026");
  assert.equal(out.list[1], "y");
  assert.equal(doc.list[0].chip, "{{opens:ksa}}", "the source is not changed");
});
