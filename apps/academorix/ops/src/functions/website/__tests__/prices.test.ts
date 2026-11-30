import assert from "node:assert/strict";
import { test } from "node:test";

import {
  checkLook,
  defaultVersion,
  effectiveDateOptions,
  hasOpenDraft,
  isDubaiMonthStart,
  keyParts,
  minorToText,
  nextVersionNumber,
  orderKeys,
  pathKey,
  planMonthlyPath,
  readBook,
  textToMinor,
  versionPhase,
  withValue,
  workingVersion,
} from "../prices.function.ts";

test("minor units show with two decimals and parse back without floats", () => {
  assert.equal(minorToText(44900), "449.00");
  assert.equal(minorToText(5), "0.05");
  assert.equal(textToMinor("449"), 44900);
  assert.equal(textToMinor("449.5"), 44950);
  assert.equal(textToMinor("449,50"), 44950);
  assert.equal(textToMinor("1,299.00"), 129900);
  assert.equal(textToMinor("٤٤٩٫٥٠"), 44950);
  assert.equal(textToMinor("4.499"), null);
  assert.equal(textToMinor("-1"), null);
  assert.equal(textToMinor(""), null);
  assert.equal(textToMinor("abc"), null);
});

test("the effective date picker offers only the 1st of a month, 00:00 Dubai time", () => {
  // 1 January 2027, 00:00 in Dubai (UTC+4) is 31 December 2026, 20:00 UTC.
  const earliest = "2026-12-31T20:00:00.000Z";
  assert.ok(isDubaiMonthStart(earliest));
  assert.ok(!isDubaiMonthStart("2027-01-01T00:00:00.000Z"));
  const options = effectiveDateOptions(earliest, 4);
  assert.deepEqual(options, [
    "2026-12-31T20:00:00.000Z",
    "2027-01-31T20:00:00.000Z",
    "2027-02-28T20:00:00.000Z",
    "2027-03-31T20:00:00.000Z",
  ]);
  assert.ok(options.every(isDubaiMonthStart));
  assert.deepEqual(effectiveDateOptions("not a date"), []);
});

test("a date that is not a 1st starts at the next 1st", () => {
  const options = effectiveDateOptions("2026-12-10T20:00:00.000Z", 1);
  assert.ok(isDubaiMonthStart(options[0]!));
  assert.ok(Date.parse(options[0]!) > Date.parse("2026-12-10T20:00:00.000Z"));
});

test("the book is read only in the shape the screen knows", () => {
  assert.equal(readBook(null), null);
  assert.equal(readBook({ plans: {} }), null);
  const book = readBook({ plans: {}, addOns: {}, packs: {}, meters: {} });
  assert.deepEqual(book?.trial, {});
  assert.deepEqual(book?.foundingOffers, {});
});

test("keys keep the product's order, then the rest sorted", () => {
  assert.deepEqual(orderKeys(["z", "b", "a", "c"], ["c", "a", "x"]), ["c", "a", "b", "z"]);
});

test("a cell edit changes only an existing key and never mutates the book", () => {
  const book = { plans: { starter: { monthly: { AED: 100 } } }, trial: {} };
  const path = planMonthlyPath("starter", "AED");
  assert.equal(pathKey(path), "plans.starter.monthly.AED");
  const next = withValue(book, path, 200) as typeof book;
  assert.equal(next.plans.starter.monthly.AED, 200);
  assert.equal(book.plans.starter.monthly.AED, 100);
  assert.equal(withValue(book, ["plans", "starter", "monthly", "SAR"], 1), null);
  assert.equal(withValue(book, ["plans", "nope", "monthly", "AED"], 1), null);
});

test("a dotted key says what it is about", () => {
  assert.deepEqual(keyParts("plans.starter.monthly.AED"), {
    group: "plans",
    id: "starter",
    field: "monthly",
    currency: "AED",
  });
  assert.equal(keyParts("somewhere.else").group, "other");
});

test("versions: the one being worked on, the default, the next number, one open draft", () => {
  const versions = [
    { version: 1, state: "approved", shownState: "superseded" },
    { version: 2, state: "approved", shownState: "current" },
    { version: 3, state: "draft", shownState: "draft" },
  ] as const;
  assert.equal(workingVersion(versions), 3);
  assert.equal(defaultVersion(versions, 2), 3);
  assert.equal(defaultVersion(versions.slice(0, 2), 2), 2);
  assert.equal(defaultVersion([], null), null);
  assert.equal(nextVersionNumber(versions), 4);
  assert.equal(nextVersionNumber([]), 1);
  assert.ok(hasOpenDraft(versions));
  assert.ok(!hasOpenDraft(versions.slice(0, 2)));
  assert.equal(versionPhase(versions[0]), "closed");
  assert.equal(versionPhase(versions[1]), "live");
  assert.equal(versionPhase(versions[2]), "editable");
  assert.equal(
    versionPhase({ version: 4, state: "submitted", shownState: "submitted" }),
    "waiting",
  );
});

test("a check is passing, waiting for the second operator, or failed", () => {
  assert.equal(checkLook({ ok: true, pending: false }), "pass");
  assert.equal(checkLook({ ok: false, pending: true }), "waiting");
  assert.equal(checkLook({ ok: false, pending: false }), "failed");
});
