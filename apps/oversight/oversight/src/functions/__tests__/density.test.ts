import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { DENSITY_CSS_VARS, DENSITY_ORDER, DENSITY_TOKENS, isDensity } from "../density.function.ts";

const css = readFileSync(new URL("../../styles/styles.css", import.meta.url), "utf8");

/** The `--density-*` declarations of the block opened by `selector`. */
function block(selector: string): Record<string, number> {
  const start = css.indexOf(`${selector} {\n  --density-stack`);
  assert.ok(start >= 0, `styles.css has a ${selector} density block`);
  const body = css.slice(start, css.indexOf("}", start));
  return Object.fromEntries(
    [...body.matchAll(/(--density-[\w-]+):\s*([\d.]+)rem;/g)].map((m) => [m[1]!, Number(m[2])]),
  );
}

const SELECTORS = {
  comfortable: ":root",
  compact: ':root[data-density="compact"]',
  dense: ':root[data-density="dense"]',
} as const;

test("every density defines the same token names, and each step is tighter than the one before", () => {
  const names = Object.keys(DENSITY_CSS_VARS).sort();
  for (const d of DENSITY_ORDER) assert.deepEqual(Object.keys(DENSITY_TOKENS[d]).sort(), names);
  for (let i = 1; i < DENSITY_ORDER.length; i += 1) {
    const loose = DENSITY_TOKENS[DENSITY_ORDER[i - 1]!];
    const tight = DENSITY_TOKENS[DENSITY_ORDER[i]!];
    for (const key of Object.keys(loose) as (keyof typeof loose)[])
      assert.ok(tight[key] < loose[key], `${key} shrinks`);
  }
});

test("styles.css carries exactly the token map", () => {
  for (const d of DENSITY_ORDER) {
    const declared = block(SELECTORS[d]);
    for (const [key, name] of Object.entries(DENSITY_CSS_VARS))
      assert.equal(
        declared[name],
        DENSITY_TOKENS[d][key as keyof typeof DENSITY_CSS_VARS],
        `${d} ${name}`,
      );
  }
});

test("only the three densities are accepted, and the boot script knows the same key", () => {
  assert.ok(isDensity("compact"));
  assert.ok(!isDensity("tiny"));
  assert.ok(!isDensity(null));
  const boot = readFileSync(new URL("../../../public/boot.js", import.meta.url), "utf8");
  assert.ok(boot.includes("academorix.oversight.density"));
});
