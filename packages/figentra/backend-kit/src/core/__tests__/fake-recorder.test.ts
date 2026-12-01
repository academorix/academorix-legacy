import { describe, expect, it } from "vitest";

import { fakeCalls } from "../fake-recorder";

const base = {
  name: "fake" as const,
  async charge(p: { amount: number; ref: string }) {
    return `ch_${p.ref}`;
  },
  async lookup(id: string) {
    return id;
  },
};

describe("fakeCalls", () => {
  it("records each call, matches on params, keeps non-functions", async () => {
    const f = fakeCalls("call", base, (r: string) => new Error(r));
    expect(f.impl.name).toBe("fake");
    expect(await f.impl.charge({ amount: 5, ref: "a" })).toBe("ch_a");
    await f.impl.lookup("x");
    f.assertSent({ method: "charge", params: { ref: "a" } });
    f.assertNotSent({ method: "charge", params: { ref: "b" } });
    f.assertSentCount(2);
    expect(f.calls("charge")).toEqual([{ amount: 5, ref: "a" }]);
  });

  it("a scripted failure throws once and is not recorded", async () => {
    const f = fakeCalls("call", base, (r: string) => new Error(r));
    f.failNext("declined", { method: "charge" });
    await expect(f.impl.lookup("x")).resolves.toBe("x");
    await expect(f.impl.charge({ amount: 1, ref: "a" })).rejects.toThrow("declined");
    await expect(f.impl.charge({ amount: 1, ref: "a" })).resolves.toBe("ch_a");
    f.assertSentCount(2);
  });
});
