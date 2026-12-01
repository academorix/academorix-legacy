/**
 * The Shop's module gate on kit handed out at registration (ACA-1912 follow-up, CTO ruling 30 Nov):
 * commerce's internal `issueRegistrationKit` passes the same `payments` gate as the stock endpoints
 * (`paymentsCaller`, before the permission check or any read), so with the Shop off for an academy
 * no kit leaves its shelf (`money_module_off`, nothing moved). The put-back
 * (`reverseRegistrationKit`, `issue_reversed` movements) and the kit read stay UNGATED: kit handed
 * out while the Shop was on always comes back, even after the Shop was switched off. Another
 * academy is never affected. Encore suite: written for ci-box, not run on box 1.
 */
import { join } from "node:path";

import { fromPublicId, newPublicId, withTenant } from "@academorix/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { commerce, config } from "~encore/clients";

import type { AuthData } from "../../../../../../platform/service-kit/auth-data";
import { MODULE_OFF_CODE } from "../../../../../../platform/service-kit/module-gate";
import {
  declaredEndpoints,
  gateTestOperator,
  idem,
  moduleOverride,
  outcomeOf,
} from "../../../../../../platform/service-kit/testing";
import { moneyGate } from "../../commerce/functions/gate.function";
import { getOrm } from "../../../database/orm";
import { makeWorld, type World } from "../../../__tests__/test-world";

const as = (authData: AuthData) => ({ authData });
const KIT_FILE = join(__dirname, "../actions/kit-issues.ts");

/** Switches `payments` for one academy as an operator would, then drops the gate's cached answers. */
async function setPayments(tenantId: string, value: boolean | null) {
  await config.setFlagOverride(moduleOverride(tenantId, "payments", value), {
    authData: gateTestOperator,
  });
  moneyGate.reset();
}

/** A kit product with one size, 10 received at Dubai (written while the module is on). */
async function stockedShirt(w: World): Promise<string> {
  const product = (
    await commerce.upsertProduct(
      {
        idempotencyKey: idem(),
        kind: "kit",
        name: "Gate kit shirt",
        description: "",
        priceMinor: 5_000,
        currency: "AED",
        returnWindowDays: 30,
        variants: ["M"],
        sessions: null,
        active: true,
      },
      as(w.owner),
    )
  ).id;
  await commerce.moveShopStock(
    {
      idempotencyKey: idem(),
      productId: product,
      variant: "M",
      scopeId: w.dubai.id,
      reason: "received",
      quantity: 10,
    },
    as(w.owner),
  );
  return product;
}

const issue = (w: World, a: AuthData, product: string, registrationId: string) =>
  commerce.issueRegistrationKit(
    {
      idempotencyKey: idem(),
      registrationId,
      athleteId: w.athleteId,
      scopeId: w.dubai.id,
      items: [{ productId: product, variant: "M", quantity: 1 }],
    },
    as(a),
  );

/** Every movement of this registration in `w`'s academy (read under RLS, ungated). */
const movements = async (w: World, registrationId: string) =>
  withTenant(await getOrm(), w.owner, (em) =>
    em.execute<{ reason: string; delta: number }[]>(
      `SELECT reason, delta FROM shop_stock_movements
        WHERE registration_id = ?::uuid ORDER BY created_at, id`,
      [fromPublicId("registration", registrationId)],
    ),
  );

describe("registration kit gate: the code", () => {
  it("the hand-out starts at the payments gate; the put-back and the read never call it", () => {
    const byName = new Map(declaredEndpoints(KIT_FILE).map((e) => [e.name, e.body]));
    const handler = (name: string) => {
      const text = (byName.get(name) ?? "").replace(/\s+/g, " ");
      return text.slice(text.indexOf("guard(async () => {"));
    };
    expect(
      handler("issueRegistrationKit").startsWith(
        "guard(async () => { const a = await paymentsCaller();",
      ),
    ).toBe(true);
    for (const name of ["reverseRegistrationKit", "registrationKit"]) {
      const body = handler(name);
      expect({ name, found: body.length > 0 }).toEqual({ name, found: true });
      expect({ name, gated: /paymentsCaller|requireModule|moneyGate/.test(body) }).toEqual({
        name,
        gated: false,
      });
    }
  });
});

describe("registration kit gate: the Shop is off", () => {
  let w: World;
  let other: World;
  let product = "";
  let otherProduct = "";
  /** Handed out while the module was on, to be put back once it is off. */
  let handedOut = "";

  beforeAll(async () => {
    w = await makeWorld("kitgate");
    other = await makeWorld("kitgate2");
    product = await stockedShirt(w);
    otherProduct = await stockedShirt(other);
    handedOut = newPublicId("registration");
    await issue(w, w.frontDesk, product, handedOut);
    await setPayments(w.tenantId, false);
  });

  afterAll(async () => {
    await setPayments(w.tenantId, null);
  });

  it("refuses the hand-out with money_module_off for every role, moving nothing", async () => {
    for (const a of [w.owner, w.admin, w.frontDesk, w.finance]) {
      const registrationId = newPublicId("registration");
      expect(await outcomeOf(issue(w, a, product, registrationId))).toBe(MODULE_OFF_CODE);
      expect(await movements(w, registrationId)).toEqual([]);
      expect((await commerce.registrationKit({ registrationId }, as(w.owner))).kit).toEqual([]);
    }
  });

  it("still puts kit handed out while the Shop was on back on the shelf", async () => {
    const before = await commerce.registrationKit({ registrationId: handedOut }, as(w.owner));
    expect(before.kit).toHaveLength(1);
    expect(before.kit[0]?.reversalMovementId).toBe(null);
    const r = await commerce.reverseRegistrationKit(
      { key: `kitrev.gate.${idem()}`, registrationId: handedOut },
      as(w.frontDesk),
    );
    expect(r.reversed).toBe(1);
    expect(r.kit[0]?.reversalMovementId).toMatch(/^ssm_/);
    expect((await movements(w, handedOut)).map((m) => [m.reason, Number(m.delta)])).toEqual([
      ["issued", -1],
      ["issue_reversed", 1],
    ]);
  });

  it("leaves another academy's hand-out alone", async () => {
    const registrationId = newPublicId("registration");
    const { kit } = await issue(other, other.frontDesk, otherProduct, registrationId);
    expect(kit).toHaveLength(1);
    expect(await movements(other, registrationId)).toHaveLength(1);
  });

  it("hands kit out again once the Shop is back on", async () => {
    await setPayments(w.tenantId, true);
    const registrationId = newPublicId("registration");
    expect(await outcomeOf(issue(w, w.frontDesk, product, registrationId))).toBe("ok");
    expect(await movements(w, registrationId)).toHaveLength(1);
    await setPayments(w.tenantId, false);
  });
});
