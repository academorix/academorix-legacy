/**
 * The Shop's module gate on stock and stocktakes (ACA-776, CTO ruling 30 Nov 2026): the 11 stock and
 * stocktake endpoints pass the same `payments` gate as the Shop's orders, refunds and returns
 * (`paymentsCaller`, the `payments` row of MODULE_SERVER_GATES; the console hides
 * `/commerce/orders/shop` under the same key), so stock is off wherever the Shop is off. With
 * `payments` off for an academy every one refuses with `money_module_off`, for every role, before
 * it reads or writes anything; another academy keeps its stock; with the module on, and in
 * production with no override after the owner's all-on decision, nothing is refused by the gate.
 * Encore suite: written for ci-box, not run on box 1.
 */
import { join } from "node:path";

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { commerce, config } from "~encore/clients";

import type { AuthData } from "../../../../../../platform/service-kit/auth-data";
import { MODULE_OFF_CODE } from "../../../../../../platform/service-kit/module-gate";
import {
  declaredEndpoints,
  endpointsGatedAs,
  gateTestOperator,
  idem,
  moduleEndpoints,
  moduleFiles,
  moduleOverride,
  outcomeOf,
} from "../../../../../../platform/service-kit/testing";
import { flagEnvForTest } from "../../../../../../platform/config/src/modules/flags/services/store.service";
import { moneyGate } from "../../commerce/functions/gate.function";
import { makeWorld, type World } from "../../../__tests__/test-world";

const OFF = MODULE_OFF_CODE;
const as = (authData: AuthData) => ({ authData });
const STOCK_FILES = [
  join(__dirname, "../actions/stock.ts"),
  join(__dirname, "../actions/stocktake.ts"),
];

/** The 11 exposed stock and stocktake endpoints, sorted: every one is the Shop's (`payments`). */
const STOCK_ENDPOINTS = [
  "adminShopStock",
  "adminShopStockMovements",
  "adminShopStocktake",
  "adminShopStocktakes",
  "cancelShopStocktake",
  "moveShopStock",
  "openShopStocktake",
  "postShopStocktake",
  "recordShopStocktakeCounts",
  "setShopStockLowAt",
  "transferShopStock",
];

/** Switches `payments` for one academy as an operator would, then drops the gate's cached answers. */
async function setPayments(tenantId: string, value: boolean | null) {
  await config.setFlagOverride(moduleOverride(tenantId, "payments", value), {
    authData: gateTestOperator,
  });
  moneyGate.reset();
}

/** A kit product with two sizes in `w`'s academy (written while the module is on). */
async function kit(w: World, name: string): Promise<string> {
  const product = await commerce.upsertProduct(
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
    as(w.owner),
  );
  return product.id;
}

/** Every gated endpoint with a well-typed request on real ids (the gate answers first). */
function gated(
  w: World,
  product: string,
  stocktake: string,
): Record<string, (a: AuthData) => Promise<unknown>> {
  return {
    adminShopStock: (a) => commerce.adminShopStock({}, as(a)),
    adminShopStockMovements: (a) => commerce.adminShopStockMovements({}, as(a)),
    moveShopStock: (a) =>
      commerce.moveShopStock(
        {
          idempotencyKey: idem(),
          productId: product,
          variant: "M",
          scopeId: w.dubai.id,
          reason: "received",
          quantity: 1,
        },
        as(a),
      ),
    transferShopStock: (a) =>
      commerce.transferShopStock(
        {
          idempotencyKey: idem(),
          productId: product,
          variant: "M",
          fromScopeId: w.dubai.id,
          toScopeId: w.riyadh.id,
          quantity: 1,
        },
        as(a),
      ),
    setShopStockLowAt: (a) =>
      commerce.setShopStockLowAt(
        { idempotencyKey: idem(), productId: product, variant: "M", scopeId: w.dubai.id, lowAt: 2 },
        as(a),
      ),
    openShopStocktake: (a) =>
      commerce.openShopStocktake({ idempotencyKey: idem(), scopeId: w.dubai.id }, as(a)),
    adminShopStocktakes: (a) => commerce.adminShopStocktakes({}, as(a)),
    adminShopStocktake: (a) => commerce.adminShopStocktake({ id: stocktake }, as(a)),
    recordShopStocktakeCounts: (a) =>
      commerce.recordShopStocktakeCounts(
        {
          idempotencyKey: idem(),
          id: stocktake,
          counts: [{ productId: product, variant: "M", counted: 0 }],
        },
        as(a),
      ),
    postShopStocktake: (a) =>
      commerce.postShopStocktake({ idempotencyKey: idem(), id: stocktake }, as(a)),
    cancelShopStocktake: (a) =>
      commerce.cancelShopStocktake({ idempotencyKey: idem(), id: stocktake }, as(a)),
  };
}

/** Receives 5 of size M at Dubai and opens a stocktake at Riyadh, while the module is on. */
async function seed(w: World): Promise<{ product: string; stocktake: string }> {
  const product = await kit(w, "Gate shirt");
  await commerce.moveShopStock(
    {
      idempotencyKey: idem(),
      productId: product,
      variant: "M",
      scopeId: w.dubai.id,
      reason: "received",
      quantity: 5,
    },
    as(w.owner),
  );
  const opened = await commerce.openShopStocktake(
    { idempotencyKey: idem(), scopeId: w.riyadh.id, note: "Gate count" },
    as(w.owner),
  );
  return { product, stocktake: opened.stocktake.id };
}

describe("shop stock gate: the map", () => {
  it("lists stock.ts and stocktake.ts in the payments row", () => {
    const files = moduleFiles("payments");
    for (const f of STOCK_FILES)
      expect({ f, listed: files.includes(f) }).toEqual({ f, listed: true });
  });

  it("gates every exposed stock and stocktake endpoint as payments, none left open", () => {
    const exposed = STOCK_FILES.flatMap((f) => declaredEndpoints(f))
      .filter((e) => e.exposed)
      .map((e) => e.name)
      .sort();
    expect(exposed).toEqual(STOCK_ENDPOINTS);
    expect(endpointsGatedAs(STOCK_FILES, "payments")).toEqual(STOCK_ENDPOINTS);
    const owned = moduleEndpoints("payments");
    for (const name of STOCK_ENDPOINTS)
      expect({ name, owned: owned.includes(name) }).toEqual({ name, owned: true });
  });

  it("every one starts at the gate, before the permission check or any read", () => {
    for (const f of STOCK_FILES)
      for (const e of declaredEndpoints(f).filter((x) => x.exposed)) {
        const text = e.body.replace(/\s+/g, " ");
        const handler = text.slice(text.indexOf("guard(async () => {"));
        expect({
          name: e.name,
          first: handler.startsWith("guard(async () => { const a = await paymentsCaller();"),
        }).toEqual({
          name: e.name,
          first: true,
        });
      }
  });
});

describe("shop stock gate: the module is off", () => {
  let w: World;
  let other: World;
  let product = "";
  let stocktake = "";
  let otherProduct = "";

  beforeAll(async () => {
    w = await makeWorld("stockgate");
    other = await makeWorld("stockgate2");
    await setPayments(w.tenantId, true);
    await setPayments(other.tenantId, true);
    ({ product, stocktake } = await seed(w));
    otherProduct = (await seed(other)).product;
    await setPayments(w.tenantId, false);
  });

  afterAll(async () => {
    await setPayments(w.tenantId, null);
    await setPayments(other.tenantId, null);
  });

  it("covers every gated endpoint (a new one must be added here)", () => {
    expect(Object.keys(gated(w, product, stocktake)).sort()).toEqual(STOCK_ENDPOINTS);
  });

  it("refuses every one with money_module_off, for every role", async () => {
    const calls = Object.entries(gated(w, product, stocktake));
    for (const who of [w.owner, w.admin, w.finance, w.frontDesk, w.family])
      for (const [name, call] of calls)
        expect({ name, c: await outcomeOf(call(who)) }).toEqual({ name, c: OFF });
  });

  it("names the reason in words a person can act on", async () => {
    await expect(commerce.adminShopStock({}, as(w.owner))).rejects.toMatchObject({
      code: "failed_precondition",
      message: expect.stringMatching(/aren't switched on/),
    });
  });

  it("leaves another academy's stock answering", async () => {
    expect(await outcomeOf(commerce.adminShopStock({}, as(other.owner)))).toBe("ok");
    const levels = (await commerce.adminShopStock({ productId: otherProduct }, as(other.owner)))
      .levels;
    expect(levels.map((l) => l.onHand)).toEqual([5]);
  });

  it("moved nothing while it was off: the shelf and the stocktake are as they were", async () => {
    await setPayments(w.tenantId, true);
    try {
      const levels = (await commerce.adminShopStock({ productId: product }, as(w.owner))).levels;
      expect(levels.map((l) => ({ scopeId: l.scopeId, onHand: l.onHand, lowAt: l.lowAt }))).toEqual(
        [{ scopeId: w.dubai.id, onHand: 5, lowAt: null }],
      );
      const moves = (await commerce.adminShopStockMovements({}, as(w.owner))).movements;
      expect(moves.map((m) => m.reason)).toEqual(["received"]);
      const take = await commerce.adminShopStocktake({ id: stocktake }, as(w.owner));
      expect(take.stocktake).toMatchObject({ status: "open", countedCount: 0 });
      const takes = (await commerce.adminShopStocktakes({}, as(w.owner))).stocktakes;
      expect(takes.map((s) => s.id)).toEqual([stocktake]);
    } finally {
      await setPayments(w.tenantId, false);
    }
  });
});

describe("shop stock gate: the module is on", () => {
  let w: World;
  let product = "";
  let stocktake = "";

  beforeAll(async () => {
    w = await makeWorld("stockgateon");
    await setPayments(w.tenantId, true);
    ({ product, stocktake } = await seed(w));
  });

  afterAll(async () => {
    await setPayments(w.tenantId, null);
  });

  it("no endpoint is refused by the gate, for any role", async () => {
    for (const who of [w.owner, w.frontDesk, w.family])
      for (const [name, call] of Object.entries(gated(w, product, stocktake)))
        expect({ name, c: await outcomeOf(call(who)) }).not.toEqual({ name, c: OFF });
  });

  it("the lists answer the owner", async () => {
    expect(await outcomeOf(commerce.adminShopStock({}, as(w.owner)))).toBe("ok");
    expect(await outcomeOf(commerce.adminShopStockMovements({}, as(w.owner)))).toBe("ok");
    expect(await outcomeOf(commerce.adminShopStocktakes({}, as(w.owner)))).toBe("ok");
  });
});

/*
 * The owner's "all on now" (28 Nov 2026, FIG-88): `payments` is on in production by default, so the
 * Shop's stock answers for an academy with no override, and an operator's override still turns it
 * off for that academy.
 */
describe("shop stock gate: production after the owner's all-on decision", () => {
  let w: World;

  beforeAll(async () => {
    w = await makeWorld("stockgateprod");
    await setPayments(w.tenantId, null);
    flagEnvForTest("production");
    moneyGate.reset();
  });

  afterAll(async () => {
    flagEnvForTest(null);
    await setPayments(w.tenantId, null);
  });

  it("answers with no override, and an academy override switches it off", async () => {
    expect(await outcomeOf(commerce.adminShopStock({}, as(w.owner)))).toBe("ok");
    expect(await outcomeOf(commerce.adminShopStocktakes({}, as(w.owner)))).toBe("ok");
    await setPayments(w.tenantId, false);
    expect(await outcomeOf(commerce.adminShopStock({}, as(w.owner)))).toBe(OFF);
    expect(await outcomeOf(commerce.adminShopStocktakes({}, as(w.owner)))).toBe(OFF);
  });
});
