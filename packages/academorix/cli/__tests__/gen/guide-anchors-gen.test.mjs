#!/usr/bin/env node
// The guide anchor manifest generator: drift, undefined anchors and the sidebar's route anchors.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const { buildManifest, collectAnchors, render } =
  await import("../../src/core/scripts/gen/guide-anchors-gen.script.mjs");
const root = join(dirname(fileURLToPath(import.meta.url)), "../../../../..");

function fixture(files) {
  const dir = mkdtempSync(join(tmpdir(), "guide-anchors-"));
  for (const [p, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, p)), { recursive: true });
    writeFileSync(join(dir, p), text);
  }
  return dir;
}

test("the committed manifest is what the generator writes (drift check)", async () => {
  const { rows, undefinedAnchors } = await buildManifest();
  assert.deepEqual(undefinedAnchors, []);
  const committed = readFileSync(
    join(root, "packages/academorix/domain/src/core/generated/guide-manifest.ts"),
    "utf8",
  );
  assert.equal(committed, render(rows));
});

test("collects guideId anchors per app and fails on an undefined one", async () => {
  const consoleDir = fixture({
    "a.tsx": `<Button guideId="invoices.sendReminder" />\n<Tab guideId={"header.help"} />`,
    "b.ts": `const p = { guideId: "invoices.madeUp" };\nnavAnchor(route)`,
    "c.test.tsx": `<Button guideId="ignored.inTests" />`,
  });
  const mobileDir = fixture({ "t.tsx": `<Row guideId="tours.welcome" />` });
  const collected = collectAnchors({ console: [consoleDir], mobile: [mobileDir] });
  assert.deepEqual([...collected.found.console.keys()].sort(), [
    "header.help",
    "invoices.madeUp",
    "invoices.sendReminder",
  ]);
  const { rows, undefinedAnchors } = await buildManifest(collected);
  assert.equal(undefinedAnchors.length, 1);
  assert.match(undefinedAnchors[0], /^invoices\.madeUp/);
  assert.deepEqual(rows["invoices.sendReminder"].apps, ["console"]);
  assert.equal(rows["invoices.sendReminder"].write, true);
  assert.deepEqual(rows["tours.welcome"].apps, ["mobile"]);
  // An anchor defined but placed nowhere is not in the manifest.
  assert.equal(rows["athletes.new"], undefined);
  // The sidebar's navAnchor gives a row per console route.
  assert.equal(rows["nav.finance.invoices"].label, "assistant.ui.route.finance.invoices");
  assert.equal(rows["nav.tours"], undefined);
});
