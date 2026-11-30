// node --test packages/academorix/cli/__tests__/structure/product-boundaries.test.mjs  (pnpm academorix test structure)
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  boundaryKey,
  boundaryRows,
  compareBoundaries,
  renderBaseline,
  unitLabel,
} from "../../src/core/structure/functions/product-boundaries.function.mjs";

const edge = (over) => ({
  path: "services/pay/finance/src/a.ts",
  line: 3,
  from: "services/pay/finance",
  to: "services/academorix/people",
  via: "package",
  fromProduct: "pay",
  toProduct: "academorix",
  fromLabels: [],
  toLabels: [],
  kind: "crossing",
  intra: false,
  test: false,
  names: [],
  toPaths: [],
  lines: [3],
  ...over,
});

test("a unit is named by its layer and leaf, so a move between product folders keeps the key", () => {
  assert.equal(unitLabel("services/pay/finance"), "services:finance");
  assert.equal(unitLabel("services/platform/finance"), "services:finance");
  assert.equal(unitLabel("apps/console"), "apps:console");
});

test("a crossing is keyed by units, how it reaches and the file inside the from unit", () => {
  assert.equal(boundaryKey(edge({})), "services:finance > services:people | package | src/a.ts");
});

test("only crossings count: an edge inside one product is not a row", () => {
  const rows = boundaryRows([
    edge({}),
    edge({
      kind: "intra",
      fromProduct: "pay",
      toProduct: "pay",
      path: "services/pay/finance/src/b.ts",
    }),
  ]);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].path, "services/pay/finance/src/a.ts");
});

test("the baseline allows what exists and fails what is new", () => {
  const rows = boundaryRows([edge({}), edge({ path: "services/pay/finance/src/c.ts", line: 9 })]);
  const baseline = JSON.parse(renderBaseline(rows.slice(0, 1)));
  const { added, removed } = compareBoundaries(rows, baseline);
  assert.deepEqual(
    added.map((r) => r.path),
    ["services/pay/finance/src/c.ts"],
  );
  assert.deepEqual(removed, []);
});

test("a crossing that is gone shows as removed and never fails", () => {
  const rows = boundaryRows([edge({})]);
  const baseline = JSON.parse(
    renderBaseline(boundaryRows([edge({}), edge({ path: "services/pay/finance/src/d.ts" })])),
  );
  const { added, removed } = compareBoundaries(rows, baseline);
  assert.equal(added.length, 0);
  assert.deepEqual(removed, ["services:finance > services:people | package | src/d.ts"]);
});

test("without a baseline every crossing is new", () => {
  const { added } = compareBoundaries(boundaryRows([edge({})]), null);
  assert.equal(added.length, 1);
});

test("the baseline is stable: sorted, no date, the same text twice", () => {
  const rows = boundaryRows([edge({ path: "services/pay/finance/src/z.ts" }), edge({})]);
  const a = renderBaseline(rows);
  assert.equal(a, renderBaseline([...rows].reverse().sort((x, y) => (x.key < y.key ? -1 : 1))));
  assert.deepEqual(JSON.parse(a).crossings, [...JSON.parse(a).crossings].sort());
  assert.equal(JSON.parse(a).count, 2);
});
