import { describe, expect, it, vi } from "vitest";

import { HTTP_ROUTES } from "../routes";

/*
 * Settings › Pricing "New plan" / "New pack" (ACA-2207): a plan is one `upsertPlan` call, a pack is
 * the catalogue product of kind `session_pack` (the kind is fixed here, not taken from the screen).
 */

type Impl = (c: unknown) => (i: unknown) => Promise<unknown>;

describe("catalogue create routes", () => {
  it("createMembershipPlan sends the plan as given to upsertPlan", async () => {
    const upsertPlan = vi.fn(async (i: unknown) => i);
    const route = HTTP_ROUTES.createMembershipPlan!;
    expect(route.endpoint).toBe("POST /commerce/admin/plans");
    const input = {
      idempotencyKey: "k1",
      name: "Gold",
      cadence: "monthly",
      priceMinor: 25000,
      currency: "AED",
      description: "",
      active: true,
    };
    await (route.impl as Impl)({ enc: { commerce: { upsertPlan } } })(input);
    expect(upsertPlan.mock.calls).toEqual([[input]]);
  });

  it("createSessionPack is a session_pack product with no kit fields", async () => {
    const upsertProduct = vi.fn(async (i: unknown) => i);
    const route = HTTP_ROUTES.createSessionPack!;
    expect(route.endpoint).toBe("POST /commerce/admin/products");
    await (route.impl as Impl)({ enc: { commerce: { upsertProduct } } })({
      idempotencyKey: "k2",
      name: "10 sessions",
      description: "",
      priceMinor: 90000,
      currency: "AED",
      sessions: 10,
      active: true,
    });
    expect(upsertProduct.mock.calls).toEqual([
      [
        {
          idempotencyKey: "k2",
          name: "10 sessions",
          description: "",
          priceMinor: 90000,
          currency: "AED",
          sessions: 10,
          active: true,
          kind: "session_pack",
          returnWindowDays: null,
          variants: [],
        },
      ],
    ]);
  });
});
