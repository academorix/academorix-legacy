import { describe, expect, it } from "vitest";

import { anyCardExpired, usableMethods } from "../card-expiry-model";

const card = (id: string, expMonth: number | null, expYear: number | null) => ({
  id,
  expMonth,
  expYear,
});
const all = [
  card("a", 10, 2026),
  card("b", 11, 2026),
  card("c", 1, 2027),
  card("wallet", null, null),
];

describe("usableMethods", () => {
  it("drops cards past their expiry month and counts them", () => {
    const r = usableMethods(all, "2026-11-17");
    expect(r.methods.map((m) => m.id)).toEqual(["b", "c", "wallet"]);
    expect(r.expiredHidden).toBe(1);
  });
  it("a card is valid through the last day of its expiry month", () => {
    expect(usableMethods(all, "2026-11-30").methods.map((m) => m.id)).toContain("b");
    expect(usableMethods(all, "2026-12-01").methods.map((m) => m.id)).not.toContain("b");
  });
  it("no quote yet: nothing usable, nothing hidden", () => {
    expect(usableMethods(undefined, "2026-11-17")).toEqual({ methods: [], expiredHidden: 0 });
  });
});

describe("anyCardExpired", () => {
  it("is true when one saved card has expired", () => {
    expect(anyCardExpired(all, "2026-11-17")).toBe(true);
  });
  it("is false when all are in date, wallets never expire", () => {
    expect(anyCardExpired([card("c", 1, 2027), card("w", null, null)], "2026-11-17")).toBe(false);
    expect(anyCardExpired([], "2026-11-17")).toBe(false);
  });
});
