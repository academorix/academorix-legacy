import { beforeAll, describe, expect, it } from "vitest";
import { commerce } from "~encore/clients";

import { idem } from "../../../../../../lib/testing";
import { makeWorld, type World } from "../../../__tests__/test-world";
import { slugFrom } from "../actions/collections";

/*
 * Shop collections and the family catalogue read (ACA-774, P28 slice 1): staff group catalogue
 * products into ordered collections and publish them; a family reads published collections with
 * their active products only, priced the family way, never another academy's.
 */

let W: World;
let other: World;
let shirt: string;
let shorts: string;
let archived: string;

const product = async (w: World, name: string, priceMinor: number, active = true) =>
  (
    await commerce.upsertProduct(
      {
        idempotencyKey: idem(),
        kind: "kit",
        name,
        description: "",
        priceMinor,
        currency: "AED",
        returnWindowDays: 30,
        variants: ["S", "M"],
        sessions: null,
        active,
      },
      { authData: w.owner },
    )
  ).id;

beforeAll(async () => {
  W = await makeWorld("shop");
  other = await makeWorld("shop2");
  shirt = await product(W, "Training shirt", 9_000);
  shorts = await product(W, "Training shorts", 6_000);
  archived = await product(W, "Old shirt", 5_000, false);
});

describe("slugFrom", () => {
  it("makes lower-case hyphenated words", () => {
    expect(slugFrom("  Training Wear & Kits! ")).toBe("training-wear-kits");
  });
});

describe("shop collections", () => {
  it("creates, reorders, publishes and shows a collection to a family in order", async () => {
    const created = await commerce.saveShopCollection(
      { idempotencyKey: idem(), name: "Training wear", productIds: [shirt, shorts] },
      { authData: W.owner },
    );
    expect(created).toMatchObject({
      slug: "training-wear",
      published: false,
      version: 1,
      productIds: [shirt, shorts],
    });

    // Not published: the family sees nothing.
    expect((await commerce.shopCatalogue({ authData: W.family })).collections).toEqual([]);

    const reordered = await commerce.saveShopCollection(
      {
        idempotencyKey: idem(),
        id: created.id,
        name: "Training wear",
        productIds: [shorts, shirt],
        version: 1,
      },
      { authData: W.owner },
    );
    expect(reordered).toMatchObject({ version: 2, productIds: [shorts, shirt] });

    const published = await commerce.publishShopCollection(
      { idempotencyKey: idem(), id: created.id, published: true },
      { authData: W.owner },
    );
    expect(published).toMatchObject({ published: true, version: 3 });

    const cat = await commerce.shopCatalogue({ authData: W.family });
    expect(cat.collections).toHaveLength(1);
    const [c] = cat.collections;
    expect(c!.products.map((p) => p.id)).toEqual([shorts, shirt]);
    expect(c!.products[0]).toMatchObject({
      name: "Training shorts",
      price: { amountMinor: 6_000, currency: "AED" },
      variants: ["S", "M"],
    });
    expect(Number.isSafeInteger(c!.products[0]!.familyPrice.totalMinor)).toBe(true);

    // Another academy sees none of it.
    expect((await commerce.shopCatalogue({ authData: other.family })).collections).toEqual([]);
    expect((await commerce.adminShopCollections({ authData: other.owner })).collections).toEqual(
      [],
    );
  });

  it("refuses a stale version, a taken slug and an archived product", async () => {
    const a = await commerce.saveShopCollection(
      { idempotencyKey: idem(), name: "Match kit", productIds: [shirt] },
      { authData: W.owner },
    );
    await expect(
      commerce.saveShopCollection(
        { idempotencyKey: idem(), id: a.id, name: "Match kit", productIds: [], version: 99 },
        { authData: W.owner },
      ),
    ).rejects.toMatchObject({ code: "aborted" });
    await expect(
      commerce.saveShopCollection(
        { idempotencyKey: idem(), name: "Another", slug: "match-kit", productIds: [] },
        { authData: W.owner },
      ),
    ).rejects.toMatchObject({ code: "already_exists" });
    await expect(
      commerce.saveShopCollection(
        { idempotencyKey: idem(), name: "Sale", productIds: [archived] },
        { authData: W.owner },
      ),
    ).rejects.toMatchObject({ code: "invalid_argument" });
  });

  it("is staff-only to manage", async () => {
    await expect(commerce.adminShopCollections({ authData: W.family })).rejects.toMatchObject({
      code: "permission_denied",
    });
    await expect(
      commerce.saveShopCollection(
        { idempotencyKey: idem(), name: "Nope", productIds: [] },
        { authData: W.family },
      ),
    ).rejects.toMatchObject({ code: "permission_denied" });
  });
});
