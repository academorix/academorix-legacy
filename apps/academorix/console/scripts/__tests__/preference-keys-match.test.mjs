import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

/*
 * The lead's follow-up F2 (HIGH-RISK-VERDICTS 18 Nov): the console must read the personal
 * preferences the server offers (appearance.recordOpen, locale.dateFormat with "d-mon-y",
 * locale.numberFormat), else a person chooses one and nothing changes. The console read them
 * under its own names (appearance.recordsOpenIn, "dmy-text") until the launch base's P1 to P7
 * landed; this test keeps the console's keys and values equal to the server's generated ones.
 */
const read = (p) => readFileSync(new URL(p, import.meta.url), "utf8");
const generated = read("../../../../../packages/academorix/api/src/core/generated/settings.ts");
const model = read("../../src/components/platform/preferences-model.ts");
const numbers = read("../../../../../packages/platform/console-kit/src/core/number-format.ts");

/** The values of a key's enum in the generated value types: `"key": "a" | "b";`. */
function serverValues(key) {
  const m = generated.match(new RegExp(`"${key.replace(".", "\\.")}": ((?:"[^"]+"(?: \\| )?)+);`));
  assert.ok(m, `${key} in the generated settings`);
  return [...m[1].matchAll(/"([^"]+)"/g)].map((x) => x[1]).sort();
}

test("records open in: the console reads the server's key", () => {
  assert.match(model, /recordsOpenIn: "appearance\.recordOpen",/);
  assert.deepEqual(serverValues("appearance.recordOpen"), ["page", "panel"]);
});

test("date format: the console offers exactly the server's values", () => {
  const list = model.match(/dateFormat: \[([^\]]+)\]/)[1];
  const console = [...list.matchAll(/"([^"]+)"/g)].map((x) => x[1]).sort();
  assert.deepEqual(console, serverValues("locale.dateFormat"));
});

test("number format: the console's styles are exactly the server's values", () => {
  const list = numbers.match(/NUMBER_STYLES = \[([^\]]+)\]/)[1];
  const console = [...list.matchAll(/"([^"]+)"/g)].map((x) => x[1]).sort();
  assert.deepEqual(console, serverValues("locale.numberFormat"));
});

test("the device time zone is not offered while the server refuses it", () => {
  const view = read("../../src/components/platform/preferences-view.tsx");
  assert.doesNotMatch(view, /id: "device",/);
});
