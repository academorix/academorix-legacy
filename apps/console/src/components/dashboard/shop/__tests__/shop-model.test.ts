import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  kitHeldBack,
  kitWindow,
  needsSizes,
  returnWindow,
  shopSummary,
  sizeList,
  type ShopProduct,
} from "../shop-model";

const product = (id: string, o: Partial<ShopProduct> = {}): ShopProduct => ({
  id: `prd_${id}` as ShopProduct["id"],
  kind: "kit",
  name: id,
  description: "",
  price: { amountMinor: 12000, currency: "AED" },
  returnWindowDays: 14,
  variants: ["S", "M"],
  sessions: null,
  active: true,
  ...o,
});

describe("shop summary", () => {
  it("counts what is on sale, hidden and kit", () => {
    const s = shopSummary([
      product("a"),
      product("b", { active: false }),
      product("c", { kind: "camp", variants: [] }),
    ]);
    assert.deepEqual(s, { total: 3, onSale: 2, hidden: 1, kit: 2 });
  });
  it("is empty for an empty shop", () => {
    assert.deepEqual(shopSummary([]), { total: 0, onSale: 0, hidden: 0, kit: 0 });
  });
});

describe("kit window", () => {
  const all = [
    product("zip"),
    product("bag", { active: false }),
    product("cap"),
    product("camp", { kind: "camp" }),
  ];
  it("shows active kit by name", () => {
    assert.deepEqual(
      kitWindow(all).map((p) => p.name),
      ["cap", "zip"],
    );
  });
  it("lists the kit held back", () => {
    assert.deepEqual(
      kitHeldBack(all).map((p) => p.name),
      ["bag"],
    );
  });
});

describe("return window and sizes", () => {
  it("reads the return window", () => {
    assert.deepEqual(returnWindow({ returnWindowDays: 14 }), { kind: "days", days: 14 });
    assert.deepEqual(returnWindow({ returnWindowDays: null }), { kind: "none" });
    assert.deepEqual(returnWindow({ returnWindowDays: 0 }), { kind: "none" });
  });
  it("cleans the size list", () => {
    assert.deepEqual(sizeList({ variants: [" S ", "M", "S", ""] }), ["S", "M"]);
  });
  it("flags kit with no size", () => {
    assert.equal(needsSizes({ kind: "kit", variants: [] }), true);
    assert.equal(needsSizes({ kind: "kit", variants: ["S"] }), false);
    assert.equal(needsSizes({ kind: "camp", variants: [] }), false);
  });
});
