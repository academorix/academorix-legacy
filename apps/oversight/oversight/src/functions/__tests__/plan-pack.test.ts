import assert from "node:assert/strict";
import { test } from "node:test";

import {
  addableAfter,
  applyChange,
  modulesInput,
  packDiff,
  previewKeys,
  reasonProblemOf,
  undoChange,
  type PendingChange,
} from "../plan-pack.function.ts";

const rules = { min: 10, max: 500, holdsAPerson: (t: string) => /@|\bMr\b/.test(t) };
const title = { en: "Module" };
const mod = (key: string, items: number) => ({ key, title, items });

test("a reason is required, 10 to 500 characters, and names no person", () => {
  assert.equal(reasonProblemOf("", rules), "empty");
  assert.equal(reasonProblemOf("   ", rules), "empty");
  assert.equal(reasonProblemOf("too short", rules), "short");
  assert.equal(reasonProblemOf("Ten chars!", rules), null);
  assert.equal(reasonProblemOf("x".repeat(500), rules), null);
  assert.equal(reasonProblemOf("x".repeat(501), rules), "long");
  assert.equal(reasonProblemOf("Ask parent@example.org to confirm.", rules), "person");
  // The length counts what is kept: the trimmed text.
  assert.equal(reasonProblemOf("   too short   ", rules), "short");
});

const add = (moduleKey: string): PendingChange => ({
  kind: "add",
  moduleKey,
  reason: "The academy runs a gym now.",
});
const remove = (moduleKey: string): PendingChange => ({
  kind: "remove",
  moduleKey,
  reason: "No football this season.",
});

test("a change replaces an earlier one on the same module, and the opposite change undoes it", () => {
  const one = applyChange([], add("facility:gym"));
  assert.equal(one.length, 1);
  const again = applyChange(one, {
    ...add("facility:gym"),
    reason: "Another reason, long enough.",
  });
  assert.equal(again.length, 1);
  assert.equal(again[0]!.reason, "Another reason, long enough.");
  assert.deepEqual(applyChange(one, remove("facility:gym")), []);
  const two = applyChange(one, remove("sport:football"));
  assert.equal(two.length, 2);
  assert.deepEqual(
    undoChange(two, "facility:gym").map((c) => c.moduleKey),
    ["sport:football"],
  );
});

test("what is sent is the changes by kind, with their reasons, or nothing", () => {
  assert.equal(modulesInput([]), undefined);
  const list = [add("facility:gym"), remove("sport:football")];
  assert.deepEqual(modulesInput(list), {
    add: [{ moduleKey: "facility:gym", reason: "The academy runs a gym now." }],
    remove: [{ moduleKey: "sport:football", reason: "No football this season." }],
  });
  assert.deepEqual(modulesInput([remove("sport:football")]), {
    remove: [{ moduleKey: "sport:football", reason: "No football this season." }],
  });
  assert.deepEqual(previewKeys(list), {
    addModules: ["facility:gym"],
    removeModules: ["sport:football"],
  });
});

test("the diff names the modules that came in and went out and the change in items, on-site items and minutes", () => {
  const base = {
    modules: [mod("core", 30), mod("sport:football", 2), mod("facility:pool", 4)],
    items: { length: 36 },
    onFile: 10,
    onSite: 26,
    estMinutes: 120,
  };
  const next = {
    modules: [mod("core", 30), mod("facility:pool", 4), mod("facility:gym", 5)],
    items: { length: 39 },
    onFile: 10,
    onSite: 29,
    estMinutes: 135,
  };
  const diff = packDiff(base, next);
  assert.deepEqual(
    diff.added.map((m) => m.key),
    ["facility:gym"],
  );
  assert.deepEqual(
    diff.removed.map((m) => m.key),
    ["sport:football"],
  );
  assert.deepEqual(diff.items, { from: 36, to: 39 });
  assert.deepEqual(diff.onSite, { from: 26, to: 29 });
  assert.deepEqual(diff.minutes, { from: 120, to: 135 });
  assert.equal(diff.changed, true);
  assert.equal(packDiff(base, base).changed, false);
});

test("a module already added in this sheet is no longer offered to add", () => {
  const addable = [{ key: "facility:gym" }, { key: "facility:transport" }];
  assert.deepEqual(
    addableAfter(addable, [add("facility:gym")]).map((m) => m.key),
    ["facility:transport"],
  );
  // A removal does not hide anything from the list of what can be added.
  assert.equal(addableAfter(addable, [remove("sport:football")]).length, 2);
});
