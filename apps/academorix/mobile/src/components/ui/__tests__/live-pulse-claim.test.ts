import { describe, expect, it } from "vitest";

import { createHaloRegistry } from "../live-pulse-claim";

describe("halo registry", () => {
  it("has no owner until something claims", () => {
    expect(createHaloRegistry().owner()).toBeNull();
  });

  it("gives the loop to the newest claim only", () => {
    const r = createHaloRegistry();
    r.claim(1);
    r.claim(2);
    expect(r.owner()).toBe(2);
  });

  it("hands the loop back when the newest releases", () => {
    const r = createHaloRegistry();
    r.claim(1);
    const release = r.claim(2);
    release();
    expect(r.owner()).toBe(1);
  });

  it("tells listeners when the owner may have changed", () => {
    const r = createHaloRegistry();
    let calls = 0;
    const off = r.subscribe(() => {
      calls += 1;
    });
    const release = r.claim(1);
    release();
    off();
    r.claim(2);
    expect(calls).toBe(2);
  });

  it("keeps the loop with the newest while an older middle claim releases", () => {
    const r = createHaloRegistry();
    r.claim(1);
    const release2 = r.claim(2);
    const release3 = r.claim(3);
    release2();
    expect(r.owner()).toBe(3);
    release3();
    expect(r.owner()).toBe(1);
  });

  it("claiming the same id twice does not stack it, and one release frees it", () => {
    const r = createHaloRegistry();
    r.claim(1);
    const release = r.claim(1);
    release();
    expect(r.owner()).toBeNull();
  });
});
