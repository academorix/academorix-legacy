#!/usr/bin/env node
/* Tests for pre-push.mjs's Encore test plan (pure: the file system is a fixture). */
import assert from "node:assert/strict";
import { test } from "node:test";
import { planEncoreTests } from "./pre-push.mjs";

const servicesTree = {
  "academy/people": ["academy/people/athletes.test.ts", "academy/people/people.test.ts"],
  "money/commerce": Array.from({ length: 30 }, (_, i) => `money/commerce/c${i}.test.ts`),
};
const io = (max = 20) => ({
  max,
  serviceOf: (rel) => Object.keys(servicesTree).find((s) => rel.startsWith(`${s}/`)) ?? null,
  testsIn: (s) => servicesTree[s] ?? [],
  exists: (rel) => Object.values(servicesTree).flat().includes(rel) || rel === "lib/errors.test.ts",
});

test("a change in a service runs that service's test files", () => {
  const plan = planEncoreTests(["services/academy/people/athletes.ts", "apps/web/x.ts"], io());
  assert.deepEqual(plan.files, [
    "academy/people/athletes.test.ts",
    "academy/people/people.test.ts",
  ]);
  assert.deepEqual(plan.services, ["academy/people"]);
  assert.equal(plan.reason, null);
});

test("nothing under services/ runs no Encore test", () => {
  const plan = planEncoreTests(["packages/figentra/i18n/src/index.ts", "README.md"], io());
  assert.deepEqual(plan.files, []);
  assert.equal(plan.reason, null);
});

test("notes in a service run nothing", () => {
  const plan = planEncoreTests(["services/academy/people/AGENTS.md"], io());
  assert.deepEqual(plan.files, []);
  assert.deepEqual(plan.services, []);
});

test("shared backend code is named and left to CI; a changed shared test still runs", () => {
  const plan = planEncoreTests(["services/lib/errors.ts", "services/lib/errors.test.ts"], io());
  assert.deepEqual(plan.files, ["lib/errors.test.ts"]);
  assert.deepEqual(plan.shared, ["lib/errors.ts"]);
});

test("over the cap: only the changed test files run, the rest is left to CI", () => {
  const plan = planEncoreTests(
    ["services/money/commerce/cart.ts", "services/money/commerce/c3.test.ts"],
    io(),
  );
  assert.deepEqual(plan.files, ["money/commerce/c3.test.ts"]);
  assert.equal(plan.deferred, 29);
  assert.match(plan.reason, /30 test files/);
});

test("over the cap with no changed test file: nothing runs here", () => {
  const plan = planEncoreTests(["services/money/commerce/cart.ts"], io());
  assert.deepEqual(plan.files, []);
  assert.equal(plan.deferred, 30);
  assert.match(plan.reason, /over 20/);
});

test("a deleted test file is not run", () => {
  const plan = planEncoreTests(["services/lib/gone.test.ts"], io());
  assert.deepEqual(plan.files, []);
});
