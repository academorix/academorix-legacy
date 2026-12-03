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

test("interim (ACA-3137): the Milan cell's list names its true place and the owner's display; the committed default list has none", async () => {
  const base = residencyDocument(registry.residencyList());
  assert.equal("hostedIn" in base, false);
  assert.equal("regions" in base, false);
  const doc = await interimDocument("eu-milan");
  assert.deepEqual(doc.hostedIn, {
    key: "eu-milan",
    interim: true,
    label: "EU (Italy)",
    cloud: "aws",
    cloudRegion: "eu-south-1",
    country: "IT",
    place: "Milan, Italy",
    serves: "uae",
  });
  assert.deepEqual(
    doc.regions.map((r) => [r.key, r.status, r.temporary, r.cloudRegion]),
    [
      ["eu-milan", "active", true, "eu-south-1"],
      ["uae", "paused", false, null],
      ["bhr", "paused", false, null],
      ["ksa", "paused", false, null],
    ],
  );
  assert.deepEqual(doc.regions[0].label, {
    en: "European Union (Milan, Italy)",
    ar: "الاتحاد الأوروبي (ميلانو، إيطاليا)",
  });
  assert.deepEqual(doc.regions[0].statusText, { en: "Active (temporary)", ar: "نشِط (مؤقتاً)" });
  for (const r of doc.regions.slice(1)) {
    assert.equal(r.statusText.en, "Paused due to current circumstances");
    assert.match(r.statusText.ar, /[\u0600-\u06FF]/);
  }
  assert.deepEqual(doc.leaves, base.leaves);
  assert.deepEqual(doc.stays, base.stays);
  assert.equal(doc.total, base.total);
  await assert.rejects(interimDocument("eu"), /no interim entry/);
  await assert.rejects(interimDocument("eu-interim"), /no interim entry/);
});

test("interim (ACA-3137): the Paris fallback shows as active only for a Paris cell", async () => {
  const doc = await interimDocument("eu-paris");
  assert.equal(doc.hostedIn.cloudRegion, "eu-west-3");
  assert.deepEqual(
    doc.regions.map((r) => [r.key, r.status]),
    [
      ["eu-paris", "active"],
      ["uae", "paused"],
      ["bhr", "paused"],
      ["ksa", "paused"],
    ],
  );
  assert.equal(doc.regions[0].label.en, "Paris, France");
  const milan = await interimDocument("eu-milan");
  assert.equal(
    milan.regions.some((r) => r.key === "eu-paris"),
    false,
  );
});

test("staging place (ACA-3137 wave h4): EU (Sweden), staging is in no residency.json, default or interim", async () => {
  const committed = readFileSync(join(root, LIST_PATH), "utf8");
  assert.doesNotMatch(committed, /eu-sweden-staging|eu_sweden|Sweden|staging-selfhost/);
  await assert.rejects(interimDocument("eu-sweden-staging"), /no interim entry/);
  for (const key of ["eu-milan", "eu-paris"]) {
    const doc = JSON.stringify(await interimDocument(key));
    assert.doesNotMatch(doc, /eu-sweden-staging|eu_sweden|Sweden/, key);
  }
});
