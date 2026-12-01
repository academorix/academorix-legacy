import assert from "node:assert/strict";
import { test } from "node:test";

const { matchOptions } =
  await import("../../src/components/land/sections/integrations/category-match.ts");

const OPTIONS = [
  { id: "all", label: "All categories" },
  { id: "payments", label: "Payments" },
  { id: "messaging", label: "Messaging" },
  { id: "calendar", label: "Calendar" },
  { id: "signin", label: "Sign-in" },
  { id: "wearables", label: "Wearables" },
  { id: "cafe", label: "Café" },
];
const ids = (q) => matchOptions(OPTIONS, q).map((o) => o.id);

test("no words, or only spaces, keep every option in order", () => {
  assert.deepEqual(
    ids(""),
    OPTIONS.map((o) => o.id),
  );
  assert.deepEqual(
    ids("   "),
    OPTIONS.map((o) => o.id),
  );
});

test("a match is a case insensitive contains", () => {
  assert.deepEqual(ids("pay"), ["payments"]);
  assert.deepEqual(ids("PAY"), ["payments"]);
  assert.deepEqual(ids("ing"), ["messaging"]);
  assert.deepEqual(ids("ar"), ["calendar", "wearables"]);
});

test("accents do not matter either way", () => {
  assert.deepEqual(ids("cafe"), ["cafe"]);
  assert.deepEqual(ids("café"), ["cafe"]);
});

test("words that match nothing give an empty list, and the typed words are trimmed", () => {
  assert.deepEqual(ids("zzz"), []);
  assert.deepEqual(ids("  mess  "), ["messaging"]);
});

const { nextCategory, firstMatchId } =
  await import("../../src/components/land/sections/integrations/category-match.ts");

test("a commit with nothing chosen keeps the current category", () => {
  assert.equal(nextCategory("payments", null), "payments");
  assert.equal(nextCategory("payments", undefined), "payments");
  assert.equal(nextCategory("payments", ""), "payments");
  assert.equal(nextCategory("all", null), "all");
});

test("a key the visitor picked is the new category, including the all option", () => {
  assert.equal(nextCategory("payments", "calendar"), "calendar");
  assert.equal(nextCategory("payments", "all"), "all");
  assert.equal(nextCategory("all", 7), "7");
});

test("Enter has a first match only while words are typed", () => {
  assert.equal(firstMatchId(OPTIONS, null), undefined);
  assert.equal(firstMatchId(OPTIONS, ""), undefined);
  assert.equal(firstMatchId(OPTIONS, "   "), undefined);
  assert.equal(firstMatchId(OPTIONS, "pay"), "payments");
  assert.equal(firstMatchId(OPTIONS, "zzz"), undefined);
});
