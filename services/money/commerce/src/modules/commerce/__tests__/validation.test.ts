import { newPublicId } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { commerce } from "~encore/clients";

import { idem } from "../../../../../../lib/testing";
import { makeWorld, type World } from "../../../__tests__/test-world";
import { overrideInstalmentPlans } from "../services/instalments";

/* Business validation answers 4xx; permission is checked before any lookup (wrong-status audit, 2026-10-10). */

let W: World;
beforeAll(async () => {
  overrideInstalmentPlans(true); // plans are refused by default (money audit J-L4)
  W = await makeWorld("validation");
});

const line = (over: Record<string, unknown> = {}) => ({
  id: "l1",
  kind: "event" as const,
  description: "Trip",
  unitMinor: 1_000,
  quantity: 1,
  ...over,
});
const quote = (lines: unknown[]) =>
  commerce.quoteOrder({ payerUserId: W.family.userID, scopeId: W.dubai.id, lines } as never, {
    authData: W.owner,
  });

describe("order quote", () => {
  it.each([0, -1, 1.5])("refuses quantity %s", async (quantity) => {
    await expect(quote([line({ quantity })])).rejects.toMatchObject({ code: "invalid_argument" });
  });
  it("refuses no lines and an unknown product", async () => {
    await expect(quote([])).rejects.toMatchObject({ code: "invalid_argument" });
    await expect(quote([line({ productId: newPublicId("product") })])).rejects.toMatchObject({
      code: "invalid_argument",
    });
  });
});

describe("permission before existence", () => {
  it("a guardian gets 403 on refund and desk payment for an id that does not exist", async () => {
    await expect(
      commerce.issueRefund(
        {
          idempotencyKey: idem(),
          orderId: newPublicId("order"),
          amountMinor: 100,
          destination: "card",
          reason: "x",
          note: "",
        },
        { authData: W.family },
      ),
    ).rejects.toMatchObject({ code: "permission_denied" });
    await expect(
      commerce.recordDeskPayment(
        { idempotencyKey: idem(), id: newPublicId("order"), method: "cash", reference: "R-1" },
        { authData: W.family },
      ),
    ).rejects.toMatchObject({ code: "permission_denied" });
  });
});

describe("wallet adjust and payment plan", () => {
  const adjust = (over: Record<string, unknown>) =>
    commerce.adjustWallet(
      {
        idempotencyKey: idem(),
        payerUserId: W.family.userID,
        amountMinor: 1_000,
        source: "manual_adjustment",
        reason: "Goodwill credit",
        ...over,
      } as never,
      { authData: W.finance },
    );
  it("refuses a non-date expiry and a lower-case currency", async () => {
    await expect(adjust({ expiresOn: "next week" })).rejects.toMatchObject({
      code: "invalid_argument",
    });
    await expect(adjust({ expiresOn: "2026-13-45" })).rejects.toMatchObject({
      code: "invalid_argument",
    });
    await expect(adjust({ currency: "aed" })).rejects.toMatchObject({ code: "invalid_argument" });
  });
  it("refuses a first due date in the past", async () => {
    await expect(
      commerce.createPaymentPlan(
        {
          idempotencyKey: idem(),
          invoiceId: newPublicId("invoice"),
          count: 2,
          firstDueOn: "2020-01-01",
          interval: "monthly",
          autopay: false,
        },
        { authData: W.finance },
      ),
    ).rejects.toMatchObject({ code: "invalid_argument" });
  });
});

describe("cases and returns", () => {
  it("refuses an unknown category, a blank subject and an unknown return reason", async () => {
    const base = {
      payerUserId: W.family.userID,
      category: "billing",
      subject: "Valid",
      description: "A long enough description.",
    };
    await expect(
      commerce.createCase(
        { idempotencyKey: idem(), ...base, category: "weather" },
        { authData: W.finance },
      ),
    ).rejects.toMatchObject({ code: "invalid_argument" });
    await expect(
      commerce.createCase(
        { idempotencyKey: idem(), ...base, subject: "  " },
        { authData: W.finance },
      ),
    ).rejects.toMatchObject({ code: "invalid_argument" });
    await expect(
      commerce.requestReturn(
        {
          idempotencyKey: idem(),
          orderId: newPublicId("order"),
          lineId: "l1",
          reason: "bored",
        } as never,
        { authData: W.family },
      ),
    ).rejects.toMatchObject({ code: "invalid_argument" });
  });
});
