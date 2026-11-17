/*
 * The Ops console's corner counter (docs/plans/radius-and-field-unification.md, section 5): the same
 * rule as the console's `apps/console/scripts/typography-ratchet.test.mjs`, with its own ceilings and
 * no allow-list. A screen writes only `rounded-control`, `rounded-surface`, `rounded-full`, their side
 * forms, `rounded-none` and `rounded-inherit`. The count may only go down; nobody raises it.
 * Measured with `node ../console/scripts/radius-codemod.mjs --root src --summary` (R1-02): 19 other
 * classes, no `rounded-full`. The first sweep (R1-03) takes the first to zero.
 */
import assert from "node:assert/strict";
import { test } from "node:test";

import { countTree } from "../../console/scripts/radius-codemod.mjs";

const OTHER_CORNERS = 19;
// 23 on 2026-11-17 after the sites revamp merged the base: 9 in the base's Website control screens and
// 14 in the sites lane's Words, Templates and shell pieces (chips, tags, count badges, status dots).
// Nothing raises it again; a pass that converts hand-drawn marks lowers it.
const PILLS = 23;
const ARBITRARY_RADII = 0;

const src = new URL("../src", import.meta.url).pathname;

test("Ops: hand-typed corner classes don't grow (write rounded-control, rounded-surface or rounded-full)", () => {
  const { other } = countTree(src, []);
  assert.ok(
    other <= OTHER_CORNERS,
    `${other} corner classes other than rounded-control / -surface / -full (ceiling ${OTHER_CORNERS}): ` +
      "run `node ../console/scripts/radius-codemod.mjs --root src --dry-run` for the plan",
  );
});

test("Ops: rounded-full doesn't grow", () => {
  const { full } = countTree(src, []);
  assert.ok(full <= PILLS, `${full} rounded-full (ceiling ${PILLS})`);
});

test("Ops: arbitrary radii don't grow", () => {
  const { arbitrary } = countTree(src, []);
  assert.ok(
    arbitrary <= ARBITRARY_RADII,
    `${arbitrary} rounded-[…] radii (ceiling ${ARBITRARY_RADII})`,
  );
});
