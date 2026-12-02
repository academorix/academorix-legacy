import assert from "node:assert/strict";
import { test } from "node:test";

import { NAV_ITEMS } from "../../components/dashboard/nav.ts";
import { moduleForPath } from "../modules.function.ts";

/*
 * ACA-867: the Media day portraits page belongs to the `mediaday` module flag (off everywhere until the
 * privacy assessment is signed), not to the `marketing` or `showcase` flags it sits beside in the nav.
 */

test("the portraits path is gated by the mediaday module, before marketing and showcase", () => {
  assert.equal(moduleForPath("/marketing/media-day"), "mediaday");
  assert.equal(moduleForPath("/marketing/media-day/"), "mediaday");
  assert.equal(moduleForPath("/marketing/showcase"), "showcase");
  assert.equal(moduleForPath("/marketing/campaigns"), "marketing");
});

test("the nav lists the portraits page once, at the gated path", () => {
  const items = NAV_ITEMS.filter((i) => i.id === "mediaday-portraits");
  assert.equal(items.length, 1);
  assert.equal(items[0]?.href, "/marketing/media-day");
});
