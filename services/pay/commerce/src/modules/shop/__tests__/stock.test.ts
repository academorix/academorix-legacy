/**
 * Shop stock per branch (ACA-774, re-cut for ACA-776): the rules of a movement (pure) and the
 * ledger end to end through the commerce endpoints (Encore suite, run on ci-box).
 */
import { newPublicId } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { commerce } from "~encore/clients";

import { authAs, grant, idem } from "../../../../../../platform/service-kit/testing";
import { makeWorld, type World } from "../../../__tests__/test-world";
import { isLow, stockDelta } from "../actions/stock";

/*
 * Shop stock per branch (ACA-774, P28 slice 2): staff receive, adjust, count and transfer kit
 * stock per node; the level never goes below zero and equals its movements; a branch-scoped
 * member sees and moves only their own branch; another academy sees nothing.
 */

let W: World;
let other: World;
let shirt: string;
let membership: string;

beforeAll(async () => {
  W = await makeWorld("stock");
  other = await makeWorld("stock2");
  shirt = (
    await commerce.upsertProduct(
      {
        idempotencyKey: idem(),
        kind: "kit",
        name: "Training shirt",
        description: "",
        priceMinor: 9_000,
        currency: "AED",
        returnWindowDays: 30,
        variants: ["S", "M"],
        sessions: null,
        active: true,
      },
      { authData: W.owner },
    )
  ).id;
  membership = (
    await commerce.upsertProduct(
      {
        idempotencyKey: idem(),
        kind: "membership",
        name: "Monthly",
        description: "",
        priceMinor: 30_000,
        currency: "AED",
        returnWindowDays: null,
        variants: [],
        sessions: null,
        active: true,
      },
      { authData: W.owner },
    )
  ).id;
});

describe("stock rules", () => {
  it("works out the change per reason", () => {
    expect(stockDelta("received", 5, 2)).toBe(5);
    expect(stockDelta("received", 0, 2)).toBeNull();
    expect(stockDelta("adjusted", -2, 9)).toBe(-2);
    expect(stockDelta("adjusted", 0, 9)).toBeNull();
    expect(stockDelta("counted", 4, 9)).toBe(-5);
    expect(stockDelta("counted", 9, 9)).toBe(0);
    expect(stockDelta("counted", 1.5, 9)).toBeNull();
    expect(isLow(3, 3)).toBe(true);
    expect(isLow(4, 3)).toBe(false);
    expect(isLow(0, null)).toBe(false);
  });
});

describe("shop stock", () => {
  it("receives, adjusts, counts and transfers, keeping the history", async () => {
    const received = await commerce.moveShopStock(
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
    expect(received.level).toMatchObject({ onHand: 10, variant: "M", scopeId: W.dubai.id });
    expect(received.movement).toMatchObject({ reason: "received", delta: 10, onHandAfter: 10 });

    await expect(
      commerce.moveShopStock(
        {
          idempotencyKey: idem(),
          productId: shirt,
          variant: "M",
          scopeId: W.dubai.id,
          reason: "adjusted",
          quantity: -11,
        },
        { authData: W.owner },
      ),
    ).rejects.toMatchObject({ code: "failed_precondition" });

    const counted = await commerce.moveShopStock(
      {
        idempotencyKey: idem(),
        productId: shirt,
        variant: "M",
        scopeId: W.dubai.id,
        reason: "counted",
        quantity: 8,
        note: "Two missing after the camp",
        version: received.level.version,
      },
      { authData: W.owner },
    );
    expect(counted.movement).toMatchObject({ reason: "counted", delta: -2, onHandAfter: 8 });

    const moved = await commerce.transferShopStock(
      {
        idempotencyKey: idem(),
        productId: shirt,
        variant: "M",
        fromScopeId: W.dubai.id,
        toScopeId: W.riyadh.id,
        quantity: 3,
      },
      { authData: W.owner },
    );
    expect(moved.from.onHand).toBe(5);
    expect(moved.to.onHand).toBe(3);

    const levels = (await commerce.adminShopStock({ productId: shirt }, { authData: W.owner }))
      .levels;
    expect(levels.map((l) => [l.scopeId, l.onHand])).toEqual(
      expect.arrayContaining([
        [W.dubai.id, 5],
        [W.riyadh.id, 3],
      ]),
    );

    const history = await commerce.adminShopStockMovements(
      { productId: shirt, scopeId: W.dubai.id },
      { authData: W.owner },
    );
    expect(history.movements.map((m) => m.reason)).toEqual(["transfer_out", "counted", "received"]);
    expect(history.movements[0]?.transferId).toBe(moved.transferId);

    const low = await commerce.setShopStockLowAt(
      { idempotencyKey: idem(), productId: shirt, variant: "M", scopeId: W.dubai.id, lowAt: 5 },
      { authData: W.owner },
    );
    expect(low).toMatchObject({ lowAt: 5, low: true });
  });

  it("refuses a stale version, a wrong size and a product that is not kit", async () => {
    await expect(
      commerce.moveShopStock(
        {
          idempotencyKey: idem(),
          productId: shirt,
          variant: "XL",
          scopeId: W.dubai.id,
          reason: "received",
          quantity: 1,
        },
        { authData: W.owner },
      ),
    ).rejects.toMatchObject({ code: "invalid_argument" });
    await expect(
      commerce.moveShopStock(
        {
          idempotencyKey: idem(),
          productId: membership,
          scopeId: W.dubai.id,
          reason: "received",
          quantity: 1,
        },
        { authData: W.owner },
      ),
    ).rejects.toMatchObject({ code: "failed_precondition" });
    await expect(
      commerce.moveShopStock(
        {
          idempotencyKey: idem(),
          productId: shirt,
          variant: "S",
          scopeId: W.dubai.id,
          reason: "received",
          quantity: 1,
          version: 99,
        },
        { authData: W.owner },
      ),
    ).rejects.toMatchObject({ code: "aborted" });
  });

  it("replays a retried movement once, never moving the stock twice", async () => {
    const request: Parameters<typeof commerce.moveShopStock>[0] = {
      idempotencyKey: idem(),
      productId: shirt,
      variant: "S",
      scopeId: W.riyadh.id,
      reason: "received",
      quantity: 4,
    };
    const first = await commerce.moveShopStock(request, { authData: W.owner });
    const again = await commerce.moveShopStock(request, { authData: W.owner });
    expect(again.movement.id).toBe(first.movement.id);
    const level = (
      await commerce.adminShopStock(
        { scopeId: W.riyadh.id, productId: shirt },
        { authData: W.owner },
      )
    ).levels.find((l) => l.variant === "S");
    expect(level?.onHand).toBe(first.level.onHand);
    await expect(
      commerce.moveShopStock({ ...request, quantity: 5 }, { authData: W.owner }),
    ).rejects.toMatchObject({ code: "failed_precondition" });
  });

  it("refuses a transfer that would take more than the branch holds", async () => {
    await expect(
      commerce.transferShopStock(
        {
          idempotencyKey: idem(),
          productId: shirt,
          variant: "S",
          fromScopeId: W.dubai.id,
          toScopeId: W.riyadh.id,
          quantity: 1_000,
        },
        { authData: W.owner },
      ),
    ).rejects.toMatchObject({ code: "failed_precondition" });
  });

  it("keeps a branch member to their branch, families out and academies apart", async () => {
    const dubaiDesk = authAs({
      tenantID: W.tenantId,
      grants: [grant("front_desk", W.dubai.path)],
      name: "Dana Desk",
    });
    const seen = (await commerce.adminShopStock({}, { authData: dubaiDesk })).levels;
    expect(seen.length).toBeGreaterThan(0);
    expect(seen.every((l) => l.scopeId === W.dubai.id)).toBe(true);
    // ACA-1912, CTO condition 30 Nov: a front desk has no structure.view, and its context lists
    // only its own branch and the academy, so a sibling branch answers exactly like another
    // academy's branch or a made-up id: not_found. A branch manager reads the whole structure
    // (GET /tenancy/structure lists every branch), so a sibling tells them nothing new:
    // permission_denied. Nothing is written on any refused path.
    const riyadhLevels = async () =>
      (await commerce.adminShopStock({ scopeId: W.riyadh.id }, { authData: W.owner })).levels.map(
        (l) => [l.productId, l.variant, l.onHand],
      );
    const before = await riyadhLevels();
    const receive = (scopeId: string, authData: typeof dubaiDesk) =>
      commerce.moveShopStock(
        {
          idempotencyKey: idem(),
          productId: shirt,
          variant: "M",
          scopeId,
          reason: "received",
          quantity: 1,
        },
        { authData },
      );
    for (const scopeId of [W.riyadh.id, other.dubai.id, newPublicId("scope")]) {
      await expect(receive(scopeId, dubaiDesk)).rejects.toMatchObject({ code: "not_found" });
      await expect(
        commerce.adminShopStock({ scopeId }, { authData: dubaiDesk }),
      ).rejects.toMatchObject({ code: "not_found" });
    }
    const dubaiManager = authAs({
      tenantID: W.tenantId,
      grants: [grant("branch_manager", W.dubai.path)],
      name: "Mona Manager",
    });
    await expect(receive(W.riyadh.id, dubaiManager)).rejects.toMatchObject({
      code: "permission_denied",
    });
    await expect(receive(other.dubai.id, dubaiManager)).rejects.toMatchObject({
      code: "not_found",
    });
    await expect(receive(newPublicId("scope"), dubaiManager)).rejects.toMatchObject({
      code: "not_found",
    });
    expect(await riyadhLevels()).toEqual(before);

    await expect(commerce.adminShopStock({}, { authData: W.family })).rejects.toMatchObject({
      code: "permission_denied",
    });
    expect((await commerce.adminShopStock({}, { authData: other.owner })).levels).toEqual([]);
    await expect(
      commerce.moveShopStock(
        {
          idempotencyKey: idem(),
          productId: shirt,
          variant: "M",
          scopeId: W.dubai.id,
          reason: "received",
          quantity: 1,
        },
        { authData: other.owner },
      ),
    ).rejects.toMatchObject({ code: "not_found" });
  });
});
