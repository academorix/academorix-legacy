import { describe, expect, it } from "vitest";

import {
  pagerPosition,
  publishListOrder,
  readListOrder,
  sameOrder,
  subscribeListOrders,
  swapPathId,
  withdrawListOrder,
} from "../record-order";

describe("pagerPosition", () => {
  it("places a record in its list, with its neighbours", () => {
    expect(pagerPosition(["a", "b", "c"], "b")).toEqual({
      index: 2,
      total: 3,
      prev: "a",
      next: "c",
    });
    expect(pagerPosition(["a", "b", "c"], "a")).toEqual({
      index: 1,
      total: 3,
      prev: undefined,
      next: "b",
    });
  });

  it("is null with no list, no id, or a record the list does not show", () => {
    expect(pagerPosition(undefined, "a")).toBeNull();
    expect(pagerPosition(["a"], null)).toBeNull();
    expect(pagerPosition(["a"], "z")).toBeNull();
  });
});

describe("the published list order", () => {
  it("is read back, and a repeat of the same order does not notify", () => {
    const owner = Symbol("list");
    let calls = 0;
    const stop = subscribeListOrders(() => {
      calls += 1;
    });
    publishListOrder("t1", ["a", "b"], owner);
    publishListOrder("t1", ["a", "b"], owner);
    expect(readListOrder("t1")).toEqual(["a", "b"]);
    expect(calls).toBe(1);
    publishListOrder("t1", ["b", "a"], owner);
    expect(calls).toBe(2);
    stop();
    withdrawListOrder("t1", owner);
  });

  it("is withdrawn only by the list that published it", () => {
    const first = Symbol("first");
    const second = Symbol("second");
    publishListOrder("t2", ["a"], first);
    publishListOrder("t2", ["b"], second);
    withdrawListOrder("t2", first);
    expect(readListOrder("t2")).toEqual(["b"]);
    withdrawListOrder("t2", second);
    expect(readListOrder("t2")).toBeUndefined();
  });
});

describe("sameOrder and swapPathId", () => {
  it("compare orders element by element", () => {
    expect(sameOrder(["a", "b"], ["a", "b"])).toBe(true);
    expect(sameOrder(["a", "b"], ["b", "a"])).toBe(false);
    expect(sameOrder(undefined, [])).toBe(false);
  });

  it("swap a whole path segment, never part of one", () => {
    expect(swapPathId("/athletes/ath_1/card", "ath_1", "ath_2")).toBe("/athletes/ath_2/card");
    expect(swapPathId("/athletes/ath_10", "ath_1", "ath_2")).toBe("/athletes/ath_10");
  });
});
