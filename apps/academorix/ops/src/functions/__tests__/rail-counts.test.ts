import assert from "node:assert/strict";
import { test } from "node:test";

import { NAV_ITEMS } from "../nav.function.ts";
import { RAIL_COUNT_CAP, railCountText, railCounts, showsCount } from "../rail-counts.ts";

const NOW = Date.parse("2026-11-30T12:00:00Z");
const inMinutes = (m: number) => new Date(NOW + m * 60_000).toISOString();
const digits = (n: number) => String(n);

test("the rail counts come from the reads", () => {
  const counts = railCounts({
    leads: [{}, {}, {}, {}],
    grants: [
      { expiresAt: inMinutes(42) },
      { expiresAt: inMinutes(5) },
      { expiresAt: inMinutes(-1) },
    ],
    grantsReadAt: NOW,
    requirements: 6,
  });
  // An ended grant is not open; the rest are.
  assert.deepEqual(counts, { leads: 4, support: 2, requirements: 6 });
});

test("a read that is not in gives no count, never a zero", () => {
  assert.deepEqual(
    railCounts({ leads: null, grants: null, grantsReadAt: NOW, requirements: null }),
    { leads: null, support: null, requirements: null },
  );
});

test("only a known number above zero is shown", () => {
  assert.equal(showsCount(null), false);
  assert.equal(showsCount(undefined), false);
  assert.equal(showsCount(0), false);
  assert.equal(showsCount(Number.NaN), false);
  assert.equal(showsCount(1), true);
  assert.equal(railCountText(0, digits), null);
  assert.equal(railCountText(null, digits), null);
});

test("the chip shows the number, and the cap with a plus beyond it", () => {
  assert.equal(railCountText(4, digits), "4");
  assert.equal(railCountText(RAIL_COUNT_CAP, digits), "99");
  assert.equal(railCountText(RAIL_COUNT_CAP + 1, digits), "99+");
  // The viewer's digits are used for the number and the cap alike.
  const arabic = (n: number) => new Intl.NumberFormat("ar-EG").format(n);
  assert.equal(railCountText(150, arabic), `${arabic(99)}+`);
});

test("Leads, Support access and Requirement reviews carry their count", () => {
  const badge = (id: string) => NAV_ITEMS.find((i) => i.id === id)?.badge;
  assert.equal(badge("leads"), "leads");
  assert.equal(badge("support"), "support");
  assert.equal(badge("requirements"), "requirements");
  assert.equal(badge("websiteApprovals"), "approvals");
  assert.equal(NAV_ITEMS.filter((i) => i.badge).length, 4);
});
