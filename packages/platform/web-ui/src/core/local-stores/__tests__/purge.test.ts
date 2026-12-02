import { PRODUCT_LOCAL_STORES } from "@academorix/domain";
import { describe, expect, it } from "vitest";

import { purgeOthersDrafts, purgeOthersUnderlays } from "../purge";

const STORES = PRODUCT_LOCAL_STORES.venue;
const PREFIX = STORES.localStoragePrefix;

function memory(entries: Record<string, string>) {
  const data = new Map(Object.entries(entries));
  return {
    data,
    get length() {
      return data.size;
    },
    key: (i: number) => [...data.keys()][i] ?? null,
    removeItem: (k: string) => void data.delete(k),
  };
}

describe("a product's local stores, by name", () => {
  it("removes the drafts of other people and keeps the person's own, whatever the academy", () => {
    const store = memory({
      [`${PREFIX}.ten_a.usr_me.ven_1`]: "mine",
      [`${PREFIX}.ten_b.usr_me.ven_2`]: "mine, another academy",
      [`${PREFIX}.ten_a.usr_other.ven_1`]: "theirs",
      [`${PREFIX}.old-key`]: "no person",
      "academorix.scope.ten_a": "not a venue key",
    });
    expect(purgeOthersDrafts(STORES, "usr_me", store)).toBe(2);
    expect([...store.data.keys()].sort()).toEqual([
      "academorix.scope.ten_a",
      `${PREFIX}.ten_a.usr_me.ven_1`,
      `${PREFIX}.ten_b.usr_me.ven_2`,
    ]);
  });

  it("with no person known, removes every draft of the product (and nothing else)", () => {
    const store = memory({ [`${PREFIX}.ten_a.usr_me.ven_1`]: "x", other: "y" });
    expect(purgeOthersDrafts(STORES, null, store)).toBe(1);
    expect([...store.data.keys()]).toEqual(["other"]);
  });

  it("does not touch another product's keys that merely start alike", () => {
    const store = memory({ [`${PREFIX}x.ten_a.usr_other.ven_1`]: "another product" });
    expect(purgeOthersDrafts(STORES, "usr_me", store)).toBe(0);
    expect(store.data.size).toBe(1);
  });

  it("does nothing, quietly, where storage is missing or refuses", async () => {
    expect(purgeOthersDrafts(STORES, "usr_me", null)).toBe(0);
    const refusing = {
      length: 1,
      key: () => {
        throw new Error("blocked");
      },
      removeItem: () => undefined,
    };
    expect(purgeOthersDrafts(STORES, "usr_me", refusing)).toBe(0);
    expect(await purgeOthersUnderlays(STORES, "usr_me", null)).toBe(0);
  });
});
