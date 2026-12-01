/**
 * Purpose: unit tests of `printableLine`: printable ASCII stays, control characters and every other script become `?`,
 *          one per character (an astral character too).
 * Boundary: test only.
 * Runtime: node (vitest)
 * Governing contract: ACA-2792 wave h4 (text receipts in printable ASCII; Arabic as a raster).
 */
import { describe, expect, it } from "vitest";

import { printableLine } from "../printable-line.function";

describe("printableLine", () => {
  it("keeps printable ASCII as it is", () => {
    expect(printableLine("Total AED 120.00 ~!@#")).toBe("Total AED 120.00 ~!@#");
  });

  it("turns control characters, Arabic, accents, signs and emoji into one ? each", () => {
    expect(printableLine("a\u001bp\u0000\u007f\u0085b")).toBe("a?p???b");
    expect(printableLine("شكرا")).toBe("????");
    expect(printableLine("Café €5 \u{1F600}")).toBe("Caf? ?5 ?");
  });
});
