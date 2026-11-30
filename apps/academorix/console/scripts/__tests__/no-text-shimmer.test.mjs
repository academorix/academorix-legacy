#!/usr/bin/env node
/*
 * Sentinel for item 44 / item 46 (B): HeroUI Pro's text-shimmer passes twMergeConfig to
 * tailwind-variants, which the catalog's version refuses. In the dev server it showed the error
 * boundary; in the production build the lazily loaded Assistant panel failed to load without a
 * console error, so the header button opened nothing. The "thinking" lines use the standard's own
 * AiThinking (ui.md, Academorix AI point 8). This keeps text-shimmer out of the console.
 */
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const SRC = fileURLToPath(new URL("../../src", import.meta.url));

function* sources(dir) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) yield* sources(p);
    else if (/\.(ts|tsx)$/.test(name)) yield p;
  }
}

test("no console source imports HeroUI Pro's text-shimmer or renders TextShimmer", () => {
  const hits = [];
  for (const file of sources(SRC)) {
    const text = readFileSync(file, "utf8");
    if (/@heroui-pro\/react\/text-shimmer|\bTextShimmer\b/.test(text)) hits.push(file);
  }
  assert.deepEqual(hits, []);
});
