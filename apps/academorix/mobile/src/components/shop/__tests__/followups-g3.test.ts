import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { familyOrderLines } from "../family-orders";

const read = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");

describe("shop follow-ups (60, 64, 68, 70-81, 69, 144, 145, 147, 76, 77)", () => {
  it("family order lines are built only from whole quantities in range (60)", () => {
    const line = { productId: "prd_1", variant: null, athleteId: null };
    expect(familyOrderLines([{ ...line, quantity: 2 }])).toHaveLength(1);
    for (const quantity of [0, -1, 1.5, Number.NaN, 11]) {
      expect(familyOrderLines([{ ...line, quantity }])).toBeNull();
    }
  });

  it("the basket belongs to the person and the academy, and sign-out forgets it (64, 76)", () => {
    const s = read("../use-basket.ts");
    expect(s).toContain("`${userId}@${tenantId}`");
    expect(s).toContain("registerRequestKeyReset(() => publish(EMPTY_BASKET))");
  });

  it("Add answers false with no owner, and the product page gives no confirmation then (77)", () => {
    expect(read("../use-basket.ts")).toContain("if (!owner) return false;");
    expect(read("../product-detail.tsx")).toContain("=== false) return;");
  });

  it("a size or child chosen before a refresh is checked against the product now (78, 79)", () => {
    const s = read("../product-detail.tsx");
    expect(s).toContain("s.label === size && s.available");
    expect(s).toContain("onAdd({ size: sizeChoice, childId: child })");
  });

  it("check-out needs totals on screen, and the basket button shuts while check-out starts (70-73, 81)", () => {
    const basket = read("../basket-view.tsx");
    expect(basket).toContain("totals === null");
    expect(basket).toContain("checkingOut");
    expect(read("../checkout-view.tsx")).toContain("totals === null");
  });

  it("a cancelled or refunded order is not shown as placed (74, 75)", () => {
    const s = read("../checkout-placed.tsx");
    expect(s).toContain('state !== "other" ? (');
  });

  it("the loyalty words never say more stamps than the goal (68)", () => {
    expect(read("../loyalty-card.tsx")).toContain(
      "Math.min(facts.stamps.earned, facts.stamps.goal)",
    );
  });

  it("the picture carousel answers the screen reader's increment and decrement (69)", () => {
    const s = read("../picture-carousel.tsx");
    expect(s).toContain("accessibilityValue");
    expect(s).toContain("onAccessibilityAction");
  });

  it("Pay opens its sheet with a selection tick, not a confirmation buzz (144)", () => {
    expect(read("../order-pay-action.tsx")).toContain("Haptics.selectionAsync()");
  });

  it("the Pay lockup is not drawn on a cancelled, draft or unpayable unpaid order (145)", () => {
    expect(read("../../../app/orders/[id].tsx")).toContain('o.status !== "cancelled"');
  });

  it("the basket journey asserts the not-open state the route shows (147)", () => {
    const y = read("../../../../__tests__/maestro/journeys/family-shop-basket.yaml");
    expect(y).not.toContain("shop.basket.empty");
    expect(y).toContain("shop-02-basket-not-open");
  });
});
