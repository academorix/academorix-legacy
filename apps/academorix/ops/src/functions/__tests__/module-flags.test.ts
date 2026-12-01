import assert from "node:assert/strict";
import { test } from "node:test";

import { isChange, isDanger, moduleRows, pickOf, valueOfPick } from "../module-flags.function.ts";

const flag = (key: string, over: Partial<Parameters<typeof moduleRows>[0][number]> = {}) => ({
  key,
  kind: "module",
  type: "boolean",
  label: key,
  default: false as boolean | number | string,
  override: null as boolean | number | string | null,
  tenantOverridable: true,
  ...over,
});

test("only module flags an operator may set for one academy become rows", () => {
  const rows = moduleRows(
    [
      flag("community"),
      flag("billing", { default: true }),
      flag("academyBranding", { kind: "capability" }),
      flag("locked", { tenantOverridable: false }),
      flag("limit", { type: "number", default: 3 }),
    ],
    [],
  );
  assert.deepEqual(
    rows.map((r) => r.key),
    ["community", "billing"],
  );
});

test("an academy without an override follows the platform setting", () => {
  const [row] = moduleRows([flag("community", { default: false, override: true })], []);
  assert.equal(row.override, null);
  assert.equal(row.effective, true);
  assert.equal(pickOf(row), "inherit");
});

test("the academy's own override wins over the platform", () => {
  const [on] = moduleRows([flag("community")], [{ key: "community", value: true }]);
  assert.equal(on.effective, true);
  assert.equal(on.platform, false);
  assert.equal(pickOf(on), "on");
  const [off] = moduleRows(
    [flag("billing", { default: true })],
    [{ key: "billing", value: false }],
  );
  assert.equal(off.effective, false);
  assert.equal(pickOf(off), "off");
});

test("a pick maps to the value sent, and inherit removes the override", () => {
  assert.equal(valueOfPick("on"), true);
  assert.equal(valueOfPick("off"), false);
  assert.equal(valueOfPick("inherit"), null);
});

test("only a different pick is a change", () => {
  const row = { override: true };
  assert.equal(isChange(row, null), false);
  assert.equal(isChange(row, "on"), false);
  assert.equal(isChange(row, "off"), true);
  assert.equal(isChange(row, "inherit"), true);
});

test("the dialog is danger-toned when the academy ends up without the module", () => {
  assert.equal(isDanger({ platform: true }, "off"), true);
  assert.equal(isDanger({ platform: true }, "on"), false);
  assert.equal(isDanger({ platform: true }, "inherit"), false);
  assert.equal(isDanger({ platform: false }, "inherit"), true);
  assert.equal(isDanger({ platform: false }, null), false);
});
