// Academorix file contract:
// Purpose: pins that the video review screens use the library's own button (rule 11 of AGENTS.md) and no hand-made `<button>`.
// Boundary: a source check over the screens' files; no rendering.
// Runtime: node --test
// Governing contract: apps/academorix/help/src/internal/standards/ui.md

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

const dir = dirname(fileURLToPath(import.meta.url));
const SCREENS = ["calibration.tsx", "events-timeline.tsx", "failed-retry.tsx", "match-review.tsx"];

describe("the video review screens", () => {
  for (const file of SCREENS)
    it(`${file} has no hand-made <button>`, () => {
      const source = readFileSync(join(dir, "..", file), "utf8");
      assert.equal(/<button[\s>]/.test(source), false);
    });
});
