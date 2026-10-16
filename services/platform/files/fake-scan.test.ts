import { afterEach, describe, expect, it } from "vitest";

import { restoreAllFakes } from "../../lib/fakes";
import { fakeScan } from "./fake-scan";
import { localProvider, scanProvider } from "./scan";

describe("fakeScan", () => {
  afterEach(restoreAllFakes);

  it("records each scan and scripts the verdict", async () => {
    const scan = fakeScan();
    scan.verdict("infected");
    expect(await scanProvider().scan("t/f1")).toBe("infected");
    scan.verdict(null);
    expect(await scanProvider().scan("t/f2")).toBeNull();
    scan.assertSent({ method: "scan" });
    scan.assertSentCount(2);
    expect(scan.sent().map((c) => c.args[0])).toEqual(["t/f1", "t/f2"]);
  });

  it("failNext makes one scan throw like an unreachable scanner", async () => {
    const scan = fakeScan();
    scan.verdict("clean");
    scan.failNext("unreachable");
    await expect(scanProvider().scan("t/f")).rejects.toThrow(/unreachable/);
    expect(await scanProvider().scan("t/f")).toBe("clean");
  });

  it("restore returns the deterministic local scanner", () => {
    const scan = fakeScan();
    expect(scanProvider()).not.toBe(localProvider);
    scan.restore();
    expect(scanProvider()).toBe(localProvider);
  });
});
