/**
 * Shop stocktakes (ACA-776): the sheet rules (pure) and the count-then-post flow on the one stock
 * ledger through the commerce endpoints (Encore suite, run on ci-box).
 */
import { newPublicId } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { commerce } from "~encore/clients";

import { authAs, grant, idem } from "../../../../../../platform/service-kit/testing";
import { makeWorld, type World } from "../../../__tests__/test-world";
import { lineVariance, validCount } from "../actions/stocktake";

/*
 * Shop stocktakes (ACA-776, P31): staff open a whole-branch count, record counts without moving
 * stock, then post — one `counted` movement per counted line carrying the stocktake id, the
 * shelf set to the count. One open stocktake per node; cancel moves nothing; a branch member
 * sees only their branch's stocktakes and another academy sees none.
 */

let W: World;
let other: World;
let shirt: string;
let cap: string;

beforeAll(async () => {
  W = await makeWorld("stocktake");
  other = await makeWorld("stocktake2");
  const kit = async (name: string, variants: string[]) =>
    (
      await commerce.upsertProduct(
        {
          idempotencyKey: idem(),
          kind: "kit",
          name,
          description: "",
          priceMinor: 5_000,
          currency: "AED",
          returnWindowDays: 30,
          variants,
          sessions: null,
          active: true,
        },
        { authData: W.owner },
      )
    ).id;
  shirt = await kit("Match shirt", ["S", "M"]);
  cap = await kit("Club cap", []);
  await commerce.moveShopStock(
    {
      idempotencyKey: idem(),
      productId: shirt,
      variant: "M",
      scopeId: W.dubai.id,
      reason: "received",
      quantity: 10,
    },
    { authData: W.owner },
  );
  await commerce.moveShopStock(
    {
      idempotencyKey: idem(),
      productId: cap,
      scopeId: W.dubai.id,
      reason: "received",
      quantity: 4,
    },
    { authData: W.owner },
  );
});

describe("stocktake rules", () => {
  it("works out the variance and checks a count", () => {
    expect(lineVariance(10, 8)).toBe(-2);
    expect(lineVariance(0, 3)).toBe(3);
    expect(lineVariance(4, null)).toBeNull();
    expect(validCount(0)).toBe(true);
    expect(validCount(null)).toBe(true);
    expect(validCount(-1)).toBe(false);
    expect(validCount(1.5)).toBe(false);
    expect(validCount("3")).toBe(false);
  });
});

describe("shop stocktakes", () => {
  it("opens a sheet, records counts blind, posts counted movements", async () => {
    const opened = await commerce.openShopStocktake(
      { idempotencyKey: idem(), scopeId: W.dubai.id, note: "End of term count" },
      { authData: W.owner },
    );
    expect(opened.stocktake).toMatchObject({
      status: "open",
      scopeId: W.dubai.id,
      countedCount: 0,
    });
    const line = (p: string, v: string | null) =>
      opened.lines.find((l) => l.productId === p && l.variant === v);
    expect(line(shirt, "M")).toMatchObject({ expected: 10, counted: null });
    expect(line(shirt, "S")).toMatchObject({ expected: 0, counted: null });
    expect(line(cap, null)).toMatchObject({ expected: 4 });

    await expect(
      commerce.openShopStocktake(
        { idempotencyKey: idem(), scopeId: W.dubai.id },
        { authData: W.owner },
      ),
    ).rejects.toMatchObject({ code: "already_exists" });

    const counted = await commerce.recordShopStocktakeCounts(
      {
        idempotencyKey: idem(),
        id: opened.stocktake.id,
        version: opened.stocktake.version,
        counts: [
          { productId: shirt, variant: "M", counted: 8 },
          { productId: cap, counted: 4 },
        ],
      },
      { authData: W.owner },
    );
    expect(counted.stocktake).toMatchObject({ countedCount: 2, varianceUnits: 2 });
    // A count moves nothing on its own.
    const before = (
      await commerce.adminShopStock(
        { scopeId: W.dubai.id, productId: shirt },
        { authData: W.owner },
      )
    ).levels.find((l) => l.variant === "M");
    expect(before?.onHand).toBe(10);

    await expect(
      commerce.recordShopStocktakeCounts(
        {
          idempotencyKey: idem(),
          id: opened.stocktake.id,
          version: opened.stocktake.version,
          counts: [{ productId: shirt, variant: "M", counted: 7 }],
        },
        { authData: W.owner },
      ),
    ).rejects.toMatchObject({ code: "aborted" });
    await expect(
      commerce.recordShopStocktakeCounts(
        {
          idempotencyKey: idem(),
          id: opened.stocktake.id,
          counts: [{ productId: shirt, variant: "XL", counted: 1 }],
        },
        { authData: W.owner },
      ),
    ).rejects.toMatchObject({ code: "invalid_argument" });

    const posted = await commerce.postShopStocktake(
      { idempotencyKey: idem(), id: opened.stocktake.id, version: counted.stocktake.version },
      { authData: W.owner },
    );
    expect(posted.stocktake.status).toBe("posted");
    expect(posted.stocktake.closedAt).not.toBeNull();
    const postedLine = (p: string, v: string | null) =>
      posted.lines.find((l) => l.productId === p && l.variant === v);
    expect(postedLine(shirt, "M")).toMatchObject({ counted: 8, postedDelta: -2 });
    expect(postedLine(cap, null)).toMatchObject({ counted: 4, postedDelta: 0 });
    expect(postedLine(shirt, "S")).toMatchObject({ counted: null, postedDelta: null });

    const history = await commerce.adminShopStockMovements(
      { scopeId: W.dubai.id },
      { authData: W.owner },
    );
    const fromCount = history.movements.filter((m) => m.stocktakeId === opened.stocktake.id);
    expect(fromCount.map((m) => [m.productId, m.reason, m.delta]).sort()).toEqual(
      [
        [cap, "counted", 0],
        [shirt, "counted", -2],
      ].sort(),
    );
    const after = (
      await commerce.adminShopStock(
        { scopeId: W.dubai.id, productId: shirt },
        { authData: W.owner },
      )
    ).levels.find((l) => l.variant === "M");
    expect(after?.onHand).toBe(8);

    await expect(
      commerce.postShopStocktake(
        { idempotencyKey: idem(), id: opened.stocktake.id },
        { authData: W.owner },
      ),
    ).rejects.toMatchObject({ code: "failed_precondition" });

    const list = await commerce.adminShopStocktakes(
      { scopeId: W.dubai.id, status: "posted" },
      { authData: W.owner },
    );
    expect(list.stocktakes.map((s) => s.id)).toContain(opened.stocktake.id);
  });

  it("replays a retried post once: one counted movement per line, never two", async () => {
    const opened = await commerce.openShopStocktake(
      { idempotencyKey: idem(), scopeId: W.dubai.id },
      { authData: W.owner },
    );
    await commerce.recordShopStocktakeCounts(
      {
        idempotencyKey: idem(),
        id: opened.stocktake.id,
        counts: [{ productId: cap, counted: 3 }],
      },
      { authData: W.owner },
    );
    const post: Parameters<typeof commerce.postShopStocktake>[0] = {
      idempotencyKey: idem(),
      id: opened.stocktake.id,
    };
    const first = await commerce.postShopStocktake(post, { authData: W.owner });
    const again = await commerce.postShopStocktake(post, { authData: W.owner });
    expect(again.stocktake).toMatchObject({ status: "posted", version: first.stocktake.version });
    const fromCount = (
      await commerce.adminShopStockMovements(
        { scopeId: W.dubai.id, productId: cap },
        { authData: W.owner },
      )
    ).movements.filter((m) => m.stocktakeId === opened.stocktake.id);
    expect(fromCount.map((m) => [m.reason, m.delta, m.onHandAfter])).toEqual([["counted", -1, 3]]);
  });

  it("refuses posting with nothing counted and cancels without moving stock", async () => {
    const opened = await commerce.openShopStocktake(
      { idempotencyKey: idem(), scopeId: W.riyadh.id },
      { authData: W.owner },
    );
    await expect(
      commerce.postShopStocktake(
        { idempotencyKey: idem(), id: opened.stocktake.id },
        { authData: W.owner },
      ),
    ).rejects.toMatchObject({ code: "failed_precondition" });
    await commerce.recordShopStocktakeCounts(
      {
        idempotencyKey: idem(),
        id: opened.stocktake.id,
        counts: [{ productId: cap, counted: 9 }],
      },
      { authData: W.owner },
    );
    const cancelled = await commerce.cancelShopStocktake(
      { idempotencyKey: idem(), id: opened.stocktake.id },
      { authData: W.owner },
    );
    expect(cancelled.stocktake.status).toBe("cancelled");
    const caps = (
      await commerce.adminShopStock({ scopeId: W.riyadh.id, productId: cap }, { authData: W.owner })
    ).levels;
    expect(caps.every((l) => l.onHand === 0)).toBe(true);
  });

  it("keeps a branch member to their branch, families out and academies apart", async () => {
    const riyadhTake = await commerce.openShopStocktake(
      { idempotencyKey: idem(), scopeId: W.riyadh.id },
      { authData: W.owner },
    );
    const dubaiDesk = authAs({
      tenantID: W.tenantId,
      grants: [grant("front_desk", W.dubai.path)],
      name: "Dana Desk",
    });
    const seen = (await commerce.adminShopStocktakes({}, { authData: dubaiDesk })).stocktakes;
    expect(seen.every((s) => s.scopeId === W.dubai.id)).toBe(true);
    await expect(
      commerce.adminShopStocktake({ id: riyadhTake.stocktake.id }, { authData: dubaiDesk }),
    ).rejects.toMatchObject({ code: "not_found" });
    await expect(
      commerce.cancelShopStocktake(
        { idempotencyKey: idem(), id: riyadhTake.stocktake.id },
        { authData: dubaiDesk },
      ),
    ).rejects.toMatchObject({ code: "not_found" });
    // ACA-1912, CTO condition 30 Nov: a front desk has no structure.view, and its context lists
    // only its own branch and the academy, so a sibling branch answers exactly like another
    // academy's branch or a made-up id: not_found. A branch manager reads the whole structure
    // (GET /tenancy/structure lists every branch), so a sibling tells them nothing new:
    // permission_denied. Nothing is written on any refused path.
    const riyadhTakes = async () =>
      (await commerce.adminShopStocktakes({ scopeId: W.riyadh.id }, { authData: W.owner }))
        .stocktakes.length;
    const before = await riyadhTakes();
    const open = (scopeId: string, authData: typeof dubaiDesk) =>
      commerce.openShopStocktake({ idempotencyKey: idem(), scopeId }, { authData });
    for (const scopeId of [W.riyadh.id, other.dubai.id, newPublicId("scope")]) {
      await expect(open(scopeId, dubaiDesk)).rejects.toMatchObject({ code: "not_found" });
      await expect(
        commerce.adminShopStocktakes({ scopeId }, { authData: dubaiDesk }),
      ).rejects.toMatchObject({ code: "not_found" });
    }
    const dubaiManager = authAs({
      tenantID: W.tenantId,
      grants: [grant("branch_manager", W.dubai.path)],
      name: "Mona Manager",
    });
    await expect(open(W.riyadh.id, dubaiManager)).rejects.toMatchObject({
      code: "permission_denied",
    });
    await expect(open(other.dubai.id, dubaiManager)).rejects.toMatchObject({ code: "not_found" });
    await expect(open(newPublicId("scope"), dubaiManager)).rejects.toMatchObject({
      code: "not_found",
    });
    expect(await riyadhTakes()).toBe(before);

    await expect(commerce.adminShopStocktakes({}, { authData: W.family })).rejects.toMatchObject({
      code: "permission_denied",
    });
    expect((await commerce.adminShopStocktakes({}, { authData: other.owner })).stocktakes).toEqual(
      [],
    );
    await expect(
      commerce.adminShopStocktake({ id: riyadhTake.stocktake.id }, { authData: other.owner }),
    ).rejects.toMatchObject({ code: "not_found" });
  });
});
