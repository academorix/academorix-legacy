import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

import {
  interimDocument,
  LIST_PATH,
  render,
  residencyDocument,
} from "../../src/core/scripts/gen/residency-list.script.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../../../../..");
const registry = await import(
  pathToFileURL(join(root, "packages/academorix/domain/src/core/platform/processors.ts")).href
);

test("the committed apps/academorix/docs/src/internal/api/residency.json is what the registry generates", () => {
  const committed = readFileSync(join(root, LIST_PATH), "utf8");
  assert.equal(committed, render(residencyDocument(registry.residencyList())));
});

test("every row is a registry processor, nothing that stays in the UAE is listed, and nothing is dropped", () => {
  const list = registry.residencyList();
  const names = new Set(registry.PROCESSOR_CATALOGUE.map((p) => p.name));
  for (const row of list.leaves) {
    assert.ok(names.has(row.name), row.name);
    assert.ok(!["cell", "device", "uae"].includes(row.where), row.name);
  }
  for (const name of list.stays) assert.ok(names.has(name), name);
  assert.equal(list.leaves.length + list.stays.length, registry.PROCESSOR_CATALOGUE.length);
});

test("Better Stack is not on the list; Anthropic is in the United States and off until the academy turns it on", () => {
  // The registry refuses the declined support chat's row (processors.ts), so the list never has it.
  const list = registry.residencyList();
  const find = (re) => list.leaves.filter((r) => re.test(r.name));
  assert.equal(find(/better ?stack/i).length, 0);
  const [ai] = find(/anthropic/i);
  assert.ok(ai, "Anthropic row");
  assert.equal(ai.where, "us");
  assert.equal(ai.group, "available_off");
  assert.equal(ai.turnedOnBy, "academy");
});

test("a row whose region is not confirmed never names a country", () => {
  for (const row of registry.residencyList().leaves.filter((r) => !r.placeConfirmed))
    assert.equal(row.place, "Location being confirmed", row.name);
});

test("rows come in the page's order: in use, behind consent, available but off", () => {
  const order = { in_use: 0, behind_consent: 1, available_off: 2 };
  const groups = registry.residencyList().leaves.map((r) => order[r.group]);
  assert.deepEqual(
    groups,
    [...groups].sort((a, b) => a - b),
  );
});

test("interim (ACA-3137): the Paris cell's list names its true place; the committed default list has none", async () => {
  const base = residencyDocument(registry.residencyList());
  assert.equal("hostedIn" in base, false);
  const doc = await interimDocument("eu-interim");
  assert.deepEqual(doc.hostedIn, {
    key: "eu-interim",
    interim: true,
    label: "EU (Paris), interim",
    cloud: "aws",
    cloudRegion: "eu-west-3",
    country: "FR",
    place: "Paris, France",
    serves: "uae",
  });
  assert.deepEqual(doc.leaves, base.leaves);
  assert.deepEqual(doc.stays, base.stays);
  assert.equal(doc.total, base.total);
  await assert.rejects(interimDocument("eu"), /no interim entry/);
});
