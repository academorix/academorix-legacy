import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const read = (f: string) => readFileSync(new URL(f, import.meta.url), "utf8");

// ACA-1917: the dashboards' "collected" is a reports read; every money write must look at the reports again.
describe("money writes refresh the reports", () => {
  it("the commerce write lists reports among the roots it refreshes and re-checks after the projection", () => {
    const src = read("../commerce.tsx");
    const roots = /const MONEY_ROOTS = \[([\s\S]*?)\] as const;/.exec(src)?.[1] ?? "";
    expect(roots).toContain('"reports"');
    expect(src).toMatch(/refreshReportsAfterMoney\(qc\)/);
  });

  it("the front desk's till payment (cash and terminal) refreshes the reports too", () => {
    const src = read("../front-desk.tsx");
    expect(src).toMatch(
      /useTakeTillPayment = \(\) =>\s*useDeskWrite\([^)]*"finance"\],\s*undefined,\s*\{ money: true \}\s*,?\s*\)/,
    );
    expect(src).toMatch(/if \(options\.money\) refreshReportsAfterMoney\(qc\)/);
  });
});
