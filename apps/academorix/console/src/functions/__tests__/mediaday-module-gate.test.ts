import assert from "node:assert/strict";
import { test } from "node:test";

import { NAV_ITEMS } from "../../components/dashboard/nav.ts";
import { moduleForPath } from "../modules.function.ts";

/*
 * ACA-867: the Media day portraits page belongs to the `mediaday` module flag (off everywhere until the
 * privacy assessment is signed), not to the `marketing` or `showcase` flags it sits beside in the nav.
 * ACA-3952: the port holds back the nav item and the route (a central-list ruling, ADR 0084 section 7),
 * so the nav may not list the page yet; when it does, it lists it once, at the gated path.
 */

test("the portraits path is gated by the mediaday module, before marketing and showcase", () => {
  assert.equal(moduleForPath("/marketing/media-day"), "mediaday");
  assert.equal(moduleForPath("/marketing/media-day/"), "mediaday");
  assert.equal(moduleForPath("/marketing/showcase"), "showcase");
  assert.equal(moduleForPath("/marketing/campaigns"), "marketing");
});

test("the nav lists the portraits page at most once, and only at the gated path", () => {
  const items = NAV_ITEMS.filter((i) => i.id === "mediaday-portraits");
  assert.ok(items.length <= 1, `listed ${items.length} times`);
  for (const item of items) {
    assert.equal(item.href, "/marketing/media-day");
    assert.equal(moduleForPath(item.href), "mediaday");
  }
});
