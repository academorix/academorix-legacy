import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

/*
 * F36 (the part I can place): the amount due on the pay sheet and the receipt is one line that shrinks to
 * fit, never cut off at a large text size or with a long amount.
 */
const src = readFileSync(
  resolve(__dirname, "..", "..", "..", "src", "app", "pay-split.tsx"),
  "utf8",
);

describe("the pay amounts fit on one line", () => {
  for (const id of ["pay.amount", "pay.receipt.amount"])
    it(`${id} shrinks to fit instead of being cut off`, () => {
      const at = src.indexOf(`testID="${id}"`);
      expect(at).toBeGreaterThan(0);
      const tag = src.slice(at, src.indexOf(">", at));
      expect(tag).toContain("numberOfLines={1}");
      expect(tag).toContain("adjustsFontSizeToFit");
      expect(tag).toContain("minimumFontScale");
    });
});
