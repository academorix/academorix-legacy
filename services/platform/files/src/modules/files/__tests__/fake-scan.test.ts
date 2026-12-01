import { afterEach, describe, expect, it } from "vitest";

import { fakeScan } from "../../../__tests__/fake-scan";
import { scanProvider } from "../actions/scan.action";

/* Row 14.25 (provider-fakes brief, step 2): the virus-scan fake behind `scanProvider()`. */

describe("fakeScan", () => {
  let av: ReturnType<typeof fakeScan>;
  afterEach(() => av.restore());

  it("answers clean and records the scan", async () => {
    av = fakeScan();
    const p = scanProvider();
    expect(p.name).toBe("fake");
    expect(await p.scan("t1/files/a.pdf")).toBe("clean");
    av.assertSent({ key: "t1/files/a.pdf" });
    av.assertSent({ key: "t1/" });
    av.assertNotSent({ key: "t2/" });
    av.assertSentCount(1);
  });

  it("scripts a verdict, a pending scan and a provider error once each", async () => {
    av = fakeScan();
    av.failNext("infected", { key: "t1/files/bad.pdf" });
    av.failNext("pending");
    const p = scanProvider();
    expect(await p.scan("t1/files/bad.pdf")).toBe("infected");
    expect(await p.scan("t1/files/b.pdf")).toBeNull();
    av.failNext("error");
    await expect(p.scan("t1/files/c.pdf")).rejects.toThrow("unavailable");
    expect(await p.scan("t1/files/c.pdf")).toBe("clean");
    expect(av.sent()).toEqual(["t1/files/c.pdf"]);
  });

  it("restores the environment's provider", () => {
    av = fakeScan();
    av.restore();
    expect(scanProvider().name).toBe("local");
  });
});
