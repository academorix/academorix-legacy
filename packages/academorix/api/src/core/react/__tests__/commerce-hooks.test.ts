import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { endpointKey } from "../../endpoint-registry";
import * as fixtures from "../../generated/fixtures";
import { endpointSpecs } from "../../generated/query-keys";
import { liveKeysFor } from "../live";

/*
 * ACA-183: the commerce reads are generated. A money write refreshes the "commerce" root (and
 * looks at the reports again), so every generated read must stay under it; an invoice change
 * pushed live reaches the console's commerce reads too.
 */

const E = endpointSpecs.commerce;
const read = (f: string) => readFileSync(new URL(f, import.meta.url), "utf8");

describe("generated commerce reads", () => {
  it("every read sits under the commerce root, so a money write refreshes it", () => {
    const specs = Object.values(E);
    expect(specs.length).toBe(52);
    for (const spec of specs) {
      expect(spec.op === "get" || spec.op === "list").toBe(true);
      expect(endpointKey(spec, {})[0]).toBe("commerce");
    }
  });

  it("no two reads share a key", () => {
    const names = Object.values(E).map((s) => JSON.stringify(endpointKey(s, {}).slice(0, 2)));
    expect(new Set(names).size).toBe(names.length);
  });

  it("the hand file keeps only the writes and the reads that cannot be generated", () => {
    const src = read("../commerce.tsx");
    expect(src).toContain('export * from "../generated/hooks/commerce"');
    expect(src).toMatch(/refreshReportsAfterMoney\(qc\)/);
    // the only hand-written query left is the POST draft quote
    expect(src.match(/useQuery\(/g)?.length).toBe(1);
  });

  it("an invoice change pushed live reaches every commerce read", () => {
    expect(liveKeysFor(["invoice"])).toContainEqual(["commerce"]);
  });

  it("shared export names get a fixture each (verification.myCases, commerce.myCases)", () => {
    expect(fixtures).toHaveProperty("commerceMyCasesFixture");
    expect(fixtures).toHaveProperty("verificationMyCasesFixture");
  });
});
