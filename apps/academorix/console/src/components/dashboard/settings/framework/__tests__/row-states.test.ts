import assert from "node:assert/strict";
import { test } from "node:test";

import { LEVEL_WORDS, rowStates, type RowStateInput } from "../row-states.ts";

const entry = {
  source: "tenant",
  overridden: false,
  locked: null,
  clamped: false,
  enforced: false,
  editable: true,
  planBlocked: false,
  planGate: null,
} as unknown as RowStateInput["entry"];
const input = (over: Partial<RowStateInput["entry"]> = {}, kind: RowStateInput["kind"] = "node") =>
  ({
    entry: { ...entry, ...over },
    meta: { operatorOnly: false },
    kind,
    branchCount: 3,
    sourceName: "Dubai Marina",
  }) as RowStateInput;
const ids = (i: RowStateInput) => rowStates(i).map((s) => s.id);

test("a value inherited from the academy says so, with a word and an icon", () => {
  const [s] = rowStates(input());
  assert.equal(s?.id, "setByAcademy");
  assert.equal(s?.key, "console.settings.r125.state.setByAcademy");
  assert.ok(s?.icon);
});

test("a value stored at this level reads 'Different here', never also an origin", () => {
  assert.deepEqual(ids(input({ overridden: true, source: "node" })), ["different"]);
});

test("a platform value is 'Set by Academorix'; a lock gives it the lock icon", () => {
  assert.equal(rowStates(input({ source: "platform" }))[0]?.icon, "circleCheck");
  const locked = rowStates(input({ source: "platform", locked: { scope: "platform", ref: null } }));
  assert.equal(locked[0]?.id, "setByAcademorix");
  assert.equal(locked[0]?.icon, "lock");
});

test("an operator-only key nobody at the academy can change reads 'Set by Academorix'", () => {
  const s = rowStates({
    ...input({ source: "default", editable: false }),
    meta: { operatorOnly: true },
  });
  assert.deepEqual(
    s.map((x) => x.id),
    ["setByAcademorix"],
  );
});

test("an enforced value applies to all N branches, or to every branch when none are known", () => {
  const all = rowStates(input({ enforced: true, source: "tenant" }, "tenant")).find(
    (s) => s.id === "appliesAll",
  );
  assert.equal(all?.key, "console.settings.r125.state.appliesAll");
  assert.equal(all?.values?.count, 3);
  const none = rowStates({ ...input({ enforced: true }, "tenant"), branchCount: 0 }).find(
    (s) => s.id === "appliesAll",
  );
  assert.equal(none?.key, "console.settings.r125.state.appliesEvery");
});

test("a plan block names the plan; a plain read-only row says read only", () => {
  const plan = rowStates(input({ editable: false, planBlocked: true, planGate: "Pro" })).find(
    (s) => s.id === "plan",
  );
  assert.deepEqual(plan?.values, { plan: "Pro" });
  assert.deepEqual(ids(input({ editable: false })), ["setByAcademy", "readOnly"]);
});

test("every state has an icon (colour is never the only signal)", () => {
  const all = [
    input({ overridden: true, source: "node" }),
    input({ source: "platform", locked: { scope: "platform", ref: null } }),
    input({ enforced: true }),
    input({ editable: false, planBlocked: true, planGate: "Pro" }),
    input({ editable: false }),
  ];
  for (const i of all) for (const s of rowStates(i)) assert.ok(s.icon, s.id);
});

test("screens name five levels and no 'scope', 'node' or 'Me'", () => {
  assert.deepEqual(Object.keys(LEVEL_WORDS).sort(), [
    "device",
    "node",
    "platform",
    "tenant",
    "user",
  ]);
});
