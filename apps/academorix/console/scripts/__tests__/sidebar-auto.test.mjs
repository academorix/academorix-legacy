#!/usr/bin/env node
/* UX backlog A7 / C2: what the sidebar's "Automatic" mode does. */
import assert from "node:assert/strict";
import { test } from "node:test";

import {
  SIDEBAR_AUTO_BREAKPOINT,
  resolveSidebarShown,
} from "../../src/components/platform/preferences-model.ts";

test("automatic: full above the breakpoint, rail below it", () => {
  assert.equal(SIDEBAR_AUTO_BREAKPOINT, 1280);
  assert.equal(resolveSidebarShown("auto", true, false), true);
  assert.equal(resolveSidebarShown("auto", false, false), false);
});

test("automatic: hover or focus on the rail expands it", () => {
  assert.equal(resolveSidebarShown("auto", false, true), true);
});

test("the fixed modes ignore hover and width", () => {
  assert.equal(resolveSidebarShown("expanded", false, false), true);
  assert.equal(resolveSidebarShown("collapsed", true, true), false);
  assert.equal(resolveSidebarShown("collapsed", false, true), false);
});
