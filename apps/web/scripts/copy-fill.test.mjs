/** `fill`: `{token}`s and ICU plural blocks per locale (Russian one/few/many, Arabic two/few). */
import assert from "node:assert/strict";
import { test } from "node:test";

import "../../../tools/scripts/ts-resolve.mjs";

const { fill } = await import("../lib/marketing/copy.ts");

const RU = "{count, plural, one {# филиал} few {# филиала} many {# филиалов} other {# филиала}}";
const AR = "{count, plural, one {فرع واحد} two {فرعان} few {# فروع} many {# فرعًا} other {# فرع}}";

test("tokens", () => {
  assert.equal(fill("From {price} / month", { price: "$5" }), "From $5 / month");
  assert.equal(fill("{missing} stays", {}), "{missing} stays");
});

test("Russian plural forms", () => {
  const f = (n) => fill(RU, { count: n }, "ru");
  assert.deepEqual([1, 2, 5, 11, 21, 22, 1.5].map(f), [
    "1 филиал",
    "2 филиала",
    "5 филиалов",
    "11 филиалов",
    "21 филиал",
    "22 филиала",
    "1.5 филиала",
  ]);
});

test("Arabic plural forms and exact matches", () => {
  const f = (n) => fill(AR, { count: n }, "ar");
  assert.deepEqual([1, 2, 3, 11, 100].map(f), [
    "فرع واحد",
    "فرعان",
    "3 فروع",
    "11 فرعًا",
    "100 فرع",
  ]);
  assert.equal(fill("{n, plural, =0 {none} other {# left}}", { n: 0 }), "none");
});

test("a plural with other tokens around it", () => {
  assert.equal(
    fill("{count, plural, one {# min} other {# mins}} · {when}", { count: 3, when: "today" }),
    "3 mins · today",
  );
});
