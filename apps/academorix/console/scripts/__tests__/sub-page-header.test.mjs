#!/usr/bin/env node
/*
 * The sub-page back arrow (apps/academorix/help/src/internal/standards/ui.md, "Sub-pages: the back header"): history back only
 * when the previous entry is a console page, otherwise the fallback.
 *
 *   node --test scripts/*.test.mjs    (= `pnpm --filter @academorix/console test`)
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { hasInAppPrevious } from "../../src/components/platform/sub-page-back.ts";

describe("sub-page back", () => {
  it("goes back in history after a console navigation", () => {
    assert.equal(hasInAppPrevious({ usr: null, key: "a1b2", idx: 1 }), true);
    assert.equal(hasInAppPrevious({ usr: null, key: "a1b2", idx: 7 }), true);
  });

  it("falls back on the entry the tab arrived on", () => {
    assert.equal(hasInAppPrevious({ usr: null, key: "default", idx: 0 }), false);
  });

  it("falls back when the history entry is not the router's", () => {
    assert.equal(hasInAppPrevious(null), false);
    assert.equal(hasInAppPrevious(undefined), false);
    assert.equal(hasInAppPrevious("idx"), false);
    assert.equal(hasInAppPrevious({}), false);
    assert.equal(hasInAppPrevious({ idx: "3" }), false);
    assert.equal(hasInAppPrevious({ idx: -1 }), false);
    assert.equal(hasInAppPrevious({ idx: 1.5 }), false);
  });
});
