import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { endpointKey, invalidationKeys } from "../../endpoint-registry";
import { endpointSpecs } from "../../generated/query-keys";
import { financeKeys } from "../finance";

/*
 * ACA-183: the finance reads and writes are generated. Every read sits under "finance", and a
 * money write refreshes "finance" and "commerce" (the wallet page's ledger summary).
 */

const E = endpointSpecs.finance;
const src = readFileSync(new URL("../finance.tsx", import.meta.url), "utf8");

describe("generated finance hooks", () => {
  it("every read sits under the finance root, each under its own name", () => {
    const reads = Object.values(E).filter((s) => s.method === "GET");
    expect(reads.length).toBe(10);
    const prefixes = reads.map((s) => JSON.stringify(endpointKey(s, {}).slice(0, 2)));
    expect(new Set(prefixes).size).toBe(prefixes.length);
    for (const s of reads) expect(endpointKey(s, {})[0]).toBe("finance");
  });

  it("every write refreshes finance and commerce", () => {
    const writes = Object.values(E).filter((s) => s.method !== "GET");
    expect(writes.length).toBe(18);
    for (const w of writes) expect(invalidationKeys(w)).toEqual([["finance"], ["commerce"]]);
  });

  it("the pay run export is the generated write: it refreshes finance and commerce, and the screen follows its job", () => {
    expect(invalidationKeys(E.exportPayRun)).toEqual([["finance"], ["commerce"]]);
    const hand = readFileSync(new URL("../finance.tsx", import.meta.url), "utf8");
    expect(hand).toContain("useExportPayRunMutation({");
    expect(hand).not.toContain("api.exportPayRun");
  });

  it("financeKeys are the generated keys, so the hand-written writes reach every read", () => {
    expect(financeKeys.run("run_1")).toEqual(endpointKey(E.payRun, { id: "run_1" }));
    expect(financeKeys.budgets("2026-11")).toEqual(
      endpointKey(E.budgetsFor, { period: "2026-11" }),
    );
    expect(financeKeys.budgets()).toEqual(endpointKey(E.budgetsFor, {}));
    expect(financeKeys.preview("2026-11")).toEqual(
      endpointKey(E.payrollPreviewFor, { month: "2026-11" }),
    );
    expect(financeKeys.all[0]).toBe("finance");
    expect(financeKeys.setup[0]).toBe("finance");
  });

  it("the hand file keeps only the hooks that cannot be generated, each with a reason", () => {
    expect(src).toContain("Stays here, with its reason");
    expect(src.match(/useMutation\(/g)?.length).toBe(2);
    expect(src.match(/useQuery\(/g)).toBeNull();
  });
});
