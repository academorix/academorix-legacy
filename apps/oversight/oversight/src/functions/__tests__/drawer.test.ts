import assert from "node:assert/strict";
import { test } from "node:test";

import {
  formatDrawers,
  parseDrawers,
  parseSheet,
  pushDrawer,
  replaceDrawer,
  withoutSheet,
  withSheet,
} from "../drawer.function.ts";

test("the address round-trips a stack of drawers", () => {
  const stack = parseDrawers(["academy:aca_elite", "area:area_x"]);
  assert.deepEqual(stack, [
    { kind: "academy", id: "aca_elite" },
    { kind: "area", id: "area_x" },
  ]);
  assert.deepEqual(formatDrawers(stack), ["academy:aca_elite", "area:area_x"]);
});

test("a case opens by the number the authority gave it", () => {
  assert.deepEqual(parseDrawers(["case:XX-2026-027"]), [{ kind: "case", id: "XX-2026-027" }]);
});

test("a request opens by the number the authority gave it", () => {
  assert.deepEqual(parseDrawers(["request:XX-2026-0113"]), [
    { kind: "request", id: "XX-2026-0113" },
  ]);
});

test("a requirement opens by the id the server gave it, and joins the stack of at most three", () => {
  const id = "aca_elite~people.first_aid";
  assert.deepEqual(parseDrawers([`requirement:${id}`]), [{ kind: "requirement", id }]);
  assert.deepEqual(formatDrawers([{ kind: "requirement", id }]), [`requirement:${id}`]);
  // A branch's requirement carries its branch after a second separator.
  const branch = "aca_elite~facilities.premises_approved~br_elite_3";
  assert.deepEqual(parseDrawers([`requirement:${branch}`]), [{ kind: "requirement", id: branch }]);
  const full = parseDrawers([
    "academy:aca_elite",
    `requirement:${id}`,
    "area:area_x",
    "office:off_a",
  ]);
  assert.equal(full.length, 3);
  // A fourth kind of drawer replaces the top one rather than stacking a fourth.
  const next = pushDrawer(full, { kind: "requirement", id: branch });
  assert.equal(next.length, 3);
  assert.deepEqual(next[2], { kind: "requirement", id: branch });
});

test("an unknown kind or a malformed part is dropped, and at most three are kept", () => {
  assert.deepEqual(parseDrawers(["child:1", "academy:", "nonsense", "office:off_a"]), [
    { kind: "office", id: "off_a" },
  ]);
  assert.equal(parseDrawers(["area:a", "area:b", "area:c", "area:d"]).length, 3);
  assert.deepEqual(parseDrawers([]), []);
});

test("opening stacks up to three, then replaces the top", () => {
  let stack = pushDrawer([], { kind: "academy", id: "1" });
  stack = pushDrawer(stack, { kind: "area", id: "2" });
  stack = pushDrawer(stack, { kind: "office", id: "3" });
  assert.equal(stack.length, 3);
  stack = pushDrawer(stack, { kind: "alert", id: "4" });
  assert.deepEqual(
    stack.map((r) => r.id),
    ["1", "2", "4"],
  );
});

test("opening what is already open does not stack it twice", () => {
  const stack = [
    { kind: "academy", id: "1" },
    { kind: "area", id: "2" },
  ] as const;
  assert.deepEqual(pushDrawer(stack, { kind: "area", id: "2" }), [...stack]);
  // Something below the top: go back to it.
  assert.deepEqual(pushDrawer(stack, { kind: "academy", id: "1" }), [{ kind: "academy", id: "1" }]);
});

test("a form sheet is named in the address, with the academy it starts from", () => {
  const params = withSheet(new URLSearchParams("month=2026-11"), "plan-inspection", "aca_x");
  assert.equal(params.toString(), "month=2026-11&sheet=plan-inspection&academy=aca_x");
  assert.deepEqual(parseSheet(params), {
    name: "plan-inspection",
    academyId: "aca_x",
    ref: null,
  });
  assert.deepEqual(parseSheet(withSheet(new URLSearchParams(), "issue-step")), {
    name: "issue-step",
    academyId: null,
    ref: null,
  });
});

test("every viewing and form sheet of a page has its own name in the address", () => {
  for (const name of [
    "alert-rules",
    "standard-versions",
    "report-schedule",
    "lead-contact",
    "approval",
  ] as const) {
    const params = withSheet(new URLSearchParams("level=high"), name);
    assert.equal(params.toString(), `level=high&sheet=${name}`);
    assert.equal(parseSheet(params)?.name, name);
    assert.equal(withoutSheet(params).toString(), "level=high");
  }
});

test("a sheet about a record that is not an academy names it with ref", () => {
  const params = withSheet(new URLSearchParams(), "lead-contact", null, "tri_1");
  assert.equal(params.toString(), "sheet=lead-contact&ref=tri_1");
  assert.deepEqual(parseSheet(params), { name: "lead-contact", academyId: null, ref: "tri_1" });
  assert.equal(withoutSheet(params).toString(), "");
});

test("an approval's sheet names its approval with ref, so a link to it opens the sheet", () => {
  const params = withSheet(new URLSearchParams("scope=requested"), "approval", null, "apr_0007");
  assert.equal(params.toString(), "scope=requested&sheet=approval&ref=apr_0007");
  assert.deepEqual(parseSheet(params), { name: "approval", academyId: null, ref: "apr_0007" });
  assert.equal(withoutSheet(params).toString(), "scope=requested");
});

test("closing a form sheet takes only its own words out of the address", () => {
  const params = withSheet(new URLSearchParams("month=2026-11"), "plan-inspection", "aca_x");
  assert.equal(withoutSheet(params).toString(), "month=2026-11");
});

test("an unknown sheet opens nothing, and a sheet waits behind an entity drawer", () => {
  assert.equal(parseSheet(new URLSearchParams("sheet=delete-everything")), null);
  assert.equal(parseSheet(new URLSearchParams("")), null);
  assert.equal(parseSheet(new URLSearchParams("sheet=issue-step&drawer=academy:aca_x")), null);
});

test("previous / next shows another record in the same drawer", () => {
  const stack = parseDrawers(["academy:aca_a", "area:area_x"]);
  // Stepping the bottom drawer closes what was stacked on it: it belonged to the other record.
  assert.deepEqual(replaceDrawer(stack, 0, { kind: "academy", id: "aca_b" }), [
    { kind: "academy", id: "aca_b" },
  ]);
  assert.deepEqual(replaceDrawer(stack, 1, { kind: "area", id: "area_y" }), [
    { kind: "academy", id: "aca_a" },
    { kind: "area", id: "area_y" },
  ]);
  // No drawer at that depth: nothing changes.
  assert.deepEqual(replaceDrawer(stack, 2, { kind: "academy", id: "aca_b" }), stack);
});
