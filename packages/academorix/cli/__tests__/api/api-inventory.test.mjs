// node --test packages/academorix/cli/__tests__/api/api-inventory.test.mjs  (pnpm academorix test api)
//
// The inventory's enum values must not follow the TypeScript checker's union order (type-id
// order, which depends on which file mentioned a literal first): `"full" | "read"` flapped
// between ["full","read"] and ["read","full"] and made `api:inventory --check` fail in CI.
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  byCodePoint,
  orderLiteralMembers,
  orderMappedRuns,
  sortLiterals,
} from "../../src/core/scripts/api/api-inventory-order.script.mjs";

test("string literals sort the same whatever order the checker hands them in", () => {
  assert.deepEqual(sortLiterals(["read", "full"]), ["full", "read"]);
  assert.deepEqual(sortLiterals(["full", "read"]), ["full", "read"]);
});

test("code-point order, not the locale's (upper case before lower case)", () => {
  assert.deepEqual(sortLiterals(["b", "a", "B", "A"]), ["A", "B", "a", "b"]);
  assert.deepEqual(["é", "f", "e"].sort(byCodePoint), ["e", "f", "é"]);
});

test("numbers sort numerically and come before strings", () => {
  assert.deepEqual(sortLiterals([10, 2, 1]), [1, 2, 10]);
  assert.deepEqual(sortLiterals(["x", 3, 1]), [1, 3, "x"]);
});

test("mapped-type properties go back to source order; the others keep their place", () => {
  // `interface X extends Omit<Y, "z"> { own }`: own members first, then Y's in key-union order.
  const p = (name, mapped, pos) => ({ name, mapped, pos });
  const props = [
    p("own", false),
    p("status", true, 30),
    p("athleteId", true, 10),
    p("tail", false),
  ];
  const order = orderMappedRuns(
    props,
    (x) => x.mapped,
    (x) => (x.pos === undefined ? [1, x.name] : [0, "y.ts", x.pos]),
  ).map((x) => x.name);
  assert.deepEqual(order, ["own", "athleteId", "status", "tail"]);
});

test("mapped properties without a declaration (Record<K, V>) sort by name", () => {
  const props = [{ name: "b" }, { name: "a" }];
  const order = orderMappedRuns(
    props,
    () => true,
    (x) => [1, x.name],
  ).map((x) => x.name);
  assert.deepEqual(order, ["a", "b"]);
});

test("the input is left as it was", () => {
  const input = ["read", "full"];
  sortLiterals(input);
  assert.deepEqual(input, ["read", "full"]);
});

test("a union of literals and other types: the literals take the literal slots in sorted order, the rest keep theirs", () => {
  const lit = (value) => ({ lit: true, value });
  const obj = { lit: false, name: "error" };
  const same = (items) =>
    orderLiteralMembers(
      items,
      (x) => x.lit,
      (x) => x.value,
    );
  const want = [lit("ok"), lit("skipped"), obj];
  assert.deepEqual(same([lit("skipped"), lit("ok"), obj]), want);
  assert.deepEqual(same([lit("ok"), lit("skipped"), obj]), want);
  assert.deepEqual(same([obj, lit("skipped"), lit("ok")]), [obj, lit("ok"), lit("skipped")]);
  assert.deepEqual(same([lit("b"), obj, lit("a")]), [lit("a"), obj, lit("b")]);
  assert.deepEqual(same([obj]), [obj]);
});
