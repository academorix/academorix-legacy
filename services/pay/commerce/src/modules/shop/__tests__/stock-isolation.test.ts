/**
 * The mandatory tenant and scope isolation test for the Shop stock ledger and its stocktakes
 * (ACA-774 / ACA-776):
 * another academy reads none of A's stock and gets not_found on A's branches; a branch-scoped grant
 * sees only its own branch; a tenant id the client slips into a request is ignored (the write lands
 * in the caller's own academy); and a query without the tenant context sees zero rows, which proves
 * `FORCE ROW LEVEL SECURITY` on `shop_stock`, `shop_stock_movements`, `shop_stocktakes` and
 * `shop_stocktake_lines`. Encore suite (ci-box).
 */
import { newPublicId, withGlobal, withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { commerce } from "~encore/clients";

import { authAs, grant, idem } from "../../../../../../platform/service-kit/testing";
import { getOrm } from "../../../database/orm";
import { makeWorld, type World } from "../../../__tests__/test-world";

let A: World;
let B: World;
let shirtA: string;
let shirtB: string;
let takeA: string;

const kit = async (w: World, name: string) =>
  (
    await commerce.upsertProduct(
      {
        idempotencyKey: idem(),
        kind: "kit",
        name,
        description: "",
        priceMinor: 7_500,
        currency: "AED",
        returnWindowDays: 30,
        variants: ["S", "M"],
        sessions: null,
        active: true,
      },
      { authData: w.owner },
    )
  ).id;

type StockTable =
  | "shop_stock"
  | "shop_stock_movements"
  | "shop_stocktakes"
  | "shop_stocktake_lines";

const countRows = async (w: World | null, table: StockTable) => {
  const orm = await getOrm();
  const sql = `SELECT COUNT(*)::text AS n FROM ${table}`;
  const rows = w
    ? await withTenant(orm, w.owner, (em) => em.execute<{ n: string }[]>(sql))
    : await withGlobal(orm, (em) => em.execute<{ n: string }[]>(sql));
  return Number(rows[0]?.n ?? "-1");
};

beforeAll(async () => {
  A = await makeWorld("stock-iso-a");
  B = await makeWorld("stock-iso-b");
  shirtA = await kit(A, "Home shirt");
  shirtB = await kit(B, "Away shirt");
  for (const scopeId of [A.dubai.id, A.riyadh.id])
    await commerce.moveShopStock(
      {
        idempotencyKey: idem(),
        productId: shirtA,
        variant: "M",
        scopeId,
        reason: "received",
        quantity: 6,
      },
      { authData: A.owner },
    );
  takeA = (
    await commerce.openShopStocktake(
      { idempotencyKey: idem(), scopeId: A.riyadh.id, note: "Term count" },
      { authData: A.owner },
    )
  ).stocktake.id;
});

describe("shop stock isolation", () => {
  it("lists none of A's levels or movements to B", async () => {
    expect((await commerce.adminShopStock({}, { authData: B.owner })).levels).toEqual([]);
    expect((await commerce.adminShopStockMovements({}, { authData: B.owner })).movements).toEqual(
      [],
    );
  });

  it("answers not_found (never permission_denied) for A's branch and product when B asks", async () => {
    await expect(
      commerce.adminShopStock({ scopeId: A.dubai.id }, { authData: B.owner }),
    ).rejects.toMatchObject({ code: "not_found" });
    await expect(
      commerce.adminShopStockMovements({ scopeId: A.dubai.id }, { authData: B.owner }),
    ).rejects.toMatchObject({ code: "not_found" });
    // B's own branch, A's product: the product is not in B's academy.
    await expect(
      commerce.moveShopStock(
        {
          idempotencyKey: idem(),
          productId: shirtA,
          variant: "M",
          scopeId: B.dubai.id,
          reason: "received",
          quantity: 1,
        },
        { authData: B.owner },
      ),
    ).rejects.toMatchObject({ code: "not_found" });
    await expect(
      commerce.transferShopStock(
        {
          idempotencyKey: idem(),
          productId: shirtA,
          variant: "M",
          fromScopeId: A.dubai.id,
          toScopeId: A.riyadh.id,
          quantity: 1,
        },
        { authData: B.owner },
      ),
    ).rejects.toMatchObject({ code: "not_found" });
    await expect(
      commerce.setShopStockLowAt(
        { idempotencyKey: idem(), productId: shirtA, variant: "M", scopeId: A.dubai.id, lowAt: 1 },
        { authData: B.owner },
      ),
    ).rejects.toMatchObject({ code: "not_found" });
    const still = (await commerce.adminShopStock({ productId: shirtA }, { authData: A.owner }))
      .levels;
    expect(still.map((l) => l.onHand).sort()).toEqual([6, 6]);
  });

  it("keeps a branch-scoped grant to its own branch", async () => {
    const riyadhDesk = authAs({
      tenantID: A.tenantId,
      grants: [grant("front_desk", A.riyadh.path)],
      name: "Rami Desk",
    });
    const levels = (await commerce.adminShopStock({}, { authData: riyadhDesk })).levels;
    expect(levels.length).toBeGreaterThan(0);
    expect(levels.every((l) => l.scopeId === A.riyadh.id)).toBe(true);
    const moves = (await commerce.adminShopStockMovements({}, { authData: riyadhDesk })).movements;
    expect(moves.every((m) => m.scopeId === A.riyadh.id)).toBe(true);
    // ACA-1912, CTO condition 30 Nov: a front desk has no structure.view, and its context lists
    // only its own branch and the academy, so a sibling branch answers exactly like another
    // academy's branch or a made-up id: not_found. A branch manager reads the whole structure
    // (GET /tenancy/structure lists every branch), so a sibling tells them nothing new:
    // permission_denied. Nothing is written on any refused path.
    const levelsA = async () =>
      (await commerce.adminShopStock({ productId: shirtA }, { authData: A.owner })).levels.map(
        (l) => [l.scopeId, l.onHand],
      );
    const before = await levelsA();
    const transferTo = (toScopeId: string, authData: typeof riyadhDesk) =>
      commerce.transferShopStock(
        {
          idempotencyKey: idem(),
          productId: shirtA,
          variant: "M",
          fromScopeId: A.riyadh.id,
          toScopeId,
          quantity: 1,
        },
        { authData },
      );
    for (const scopeId of [A.dubai.id, B.dubai.id, newPublicId("scope")]) {
      await expect(
        commerce.adminShopStock({ scopeId }, { authData: riyadhDesk }),
      ).rejects.toMatchObject({ code: "not_found" });
      await expect(transferTo(scopeId, riyadhDesk)).rejects.toMatchObject({ code: "not_found" });
    }
    const riyadhManager = authAs({
      tenantID: A.tenantId,
      grants: [grant("branch_manager", A.riyadh.path)],
      name: "Rana Manager",
    });
    await expect(
      commerce.adminShopStock({ scopeId: A.dubai.id }, { authData: riyadhManager }),
    ).rejects.toMatchObject({ code: "permission_denied" });
    await expect(transferTo(A.dubai.id, riyadhManager)).rejects.toMatchObject({
      code: "permission_denied",
    });
    await expect(transferTo(B.dubai.id, riyadhManager)).rejects.toMatchObject({
      code: "not_found",
    });
    expect(await levelsA()).toEqual(before);
  });

  it("ignores a tenant id the client slips into the request", async () => {
    // Extra fields a tampered client could send; the request type has no tenant field at all.
    const injected: Parameters<typeof commerce.moveShopStock>[0] & {
      tenantId: string;
      tenantID: string;
    } = {
      idempotencyKey: idem(),
      productId: shirtB,
      variant: "S",
      scopeId: B.dubai.id,
      reason: "received",
      quantity: 2,
      tenantId: A.tenantId,
      tenantID: A.tenantId,
    };
    const moved = await commerce.moveShopStock(injected, { authData: B.owner });
    expect(moved.level).toMatchObject({ productId: shirtB, scopeId: B.dubai.id, onHand: 2 });
    expect(
      (await commerce.adminShopStock({ productId: shirtB }, { authData: A.owner })).levels,
    ).toEqual([]);
    expect(await countRows(A, "shop_stock_movements")).toBe(2);
    expect(await countRows(B, "shop_stock_movements")).toBe(1);
  });

  it("lists none of A's stocktakes to B and answers not_found on each of them", async () => {
    expect((await commerce.adminShopStocktakes({}, { authData: B.owner })).stocktakes).toEqual([]);
    await expect(
      commerce.adminShopStocktake({ id: takeA }, { authData: B.owner }),
    ).rejects.toMatchObject({ code: "not_found" });
    await expect(
      commerce.recordShopStocktakeCounts(
        {
          idempotencyKey: idem(),
          id: takeA,
          counts: [{ productId: shirtA, variant: "M", counted: 0 }],
        },
        { authData: B.owner },
      ),
    ).rejects.toMatchObject({ code: "not_found" });
    await expect(
      commerce.postShopStocktake({ idempotencyKey: idem(), id: takeA }, { authData: B.owner }),
    ).rejects.toMatchObject({ code: "not_found" });
    await expect(
      commerce.cancelShopStocktake({ idempotencyKey: idem(), id: takeA }, { authData: B.owner }),
    ).rejects.toMatchObject({ code: "not_found" });
    await expect(
      commerce.openShopStocktake(
        { idempotencyKey: idem(), scopeId: A.dubai.id },
        { authData: B.owner },
      ),
    ).rejects.toMatchObject({ code: "not_found" });
    const mine = await commerce.adminShopStocktake({ id: takeA }, { authData: A.owner });
    expect(mine.stocktake).toMatchObject({ status: "open", countedCount: 0 });
  });

  it("keeps a branch-scoped grant away from another branch's stocktake", async () => {
    const dubaiDesk = authAs({
      tenantID: A.tenantId,
      grants: [grant("front_desk", A.dubai.path)],
      name: "Dana Desk",
    });
    const seen = (await commerce.adminShopStocktakes({}, { authData: dubaiDesk })).stocktakes;
    expect(seen.map((s) => s.id)).not.toContain(takeA);
    await expect(
      commerce.adminShopStocktake({ id: takeA }, { authData: dubaiDesk }),
    ).rejects.toMatchObject({ code: "not_found" });
    await expect(
      commerce.postShopStocktake({ idempotencyKey: idem(), id: takeA }, { authData: dubaiDesk }),
    ).rejects.toMatchObject({ code: "not_found" });
  });

  it("an unwrapped query sees zero rows (RLS ENABLE + FORCE, fail closed)", async () => {
    expect(await countRows(A, "shop_stock")).toBeGreaterThan(0);
    expect(await countRows(A, "shop_stocktakes")).toBeGreaterThan(0);
    expect(await countRows(A, "shop_stocktake_lines")).toBeGreaterThan(0);
    for (const table of [
      "shop_stock",
      "shop_stock_movements",
      "shop_stocktakes",
      "shop_stocktake_lines",
    ] satisfies StockTable[])
      expect(await countRows(null, table)).toBe(0);
    expect(await countRows(B, "shop_stocktakes")).toBe(0);
  });
});
