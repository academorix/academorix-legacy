#!/usr/bin/env node
/*
 * Row 20.34: the illustrated choice cards' preview geometry.
 *   node --test scripts/*.test.mjs    (= `pnpm --filter @academorix/console test`)
 */
import assert from "node:assert/strict";
import { test } from "node:test";

import {
  PREVIEW_H,
  PREVIEW_TOP,
  densityPreviewRows,
  sidebarPreviewWidth,
} from "../../src/components/platform/choice-previews-model.ts";

test("denser settings draw more rows in the same frame", () => {
  const comfortable = densityPreviewRows("comfortable").length;
  const compact = densityPreviewRows("compact").length;
  const dense = densityPreviewRows("dense").length;
  assert.ok(comfortable >= 2, "comfortable still shows a list");
  assert.ok(compact > comfortable);
  assert.ok(dense > compact);
});

test("density rows stay inside the frame, below the top bar", () => {
  for (const d of ["comfortable", "compact", "dense"]) {
    for (const row of densityPreviewRows(d)) {
      assert.ok(row.y > PREVIEW_TOP, `${d}: row below the top bar`);
      assert.ok(row.y + row.h <= PREVIEW_H, `${d}: row inside the frame`);
    }
  }
});

test("collapsed sidebar is the narrow rail; auto and expanded match", () => {
  assert.ok(sidebarPreviewWidth("collapsed") < sidebarPreviewWidth("expanded"));
  assert.equal(sidebarPreviewWidth("auto"), sidebarPreviewWidth("expanded"));
});
