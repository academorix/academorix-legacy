import { fakeCalls } from "@academorix/backend-kit/fake-recorder";
import { buildRegistry } from "@academorix/settings";
import { describe, expect, it } from "vitest";

import { DEFINITION_FILES } from "../../../../../../../platform/settings/src/modules/settings/functions/definitions.function";
import {
  adapterFor,
  DEFAULT_PAYMENT_PROCESSOR,
  effectivePaymentProcessor,
  FIGENTRA_PAY_CONDITIONS,
  FIGENTRA_PAY_NOT_READY,
  FIGENTRA_PAY_READINESS,
  figentraPayReady,
  PAYMENT_PROCESSOR_KEY,
  paymentProcessorProblem,
  unmetFigentraPayConditions,
  type FigentraPayReadiness,
} from "../functions/payment-processor.function";

/*
 * The Figentra Pay switch (ACA-1411): Stripe by default everywhere, Figentra Pay refused while the
 * four 17 Nov conditions are unmet, an operator-only platform setting, and the selection routes a
 * payment to the chosen adapter only. Pure: the two processors are recorded fakes, no network.
 */

const ALL_MET: FigentraPayReadiness = {
  live: true,
  provenAgainstProviderTestEnvironment: true,
  signsInAcrossRepositories: true,
  collectsPlatformFee: true,
};

const def = buildRegistry(DEFINITION_FILES)[PAYMENT_PROCESSOR_KEY]!;

/** A processor double: records each call, answers a deterministic intent. */
function processorFake(name: string) {
  return fakeCalls(
    `${name} call`,
    {
      name,
      async createPaymentIntent(p: {
        amountMinor: number;
        currency: string;
        idempotencyKey: string;
      }) {
        return { id: `pi_${name}_${p.idempotencyKey}`, clientSecret: null, status: "processing" };
      },
    },
    (code: string) => new Error(`card provider: ${code}`),
  );
}

describe("default: Stripe in every environment", () => {
  it("the setting defaults to stripe, at the platform scope only", () => {
    expect(DEFAULT_PAYMENT_PROCESSOR).toBe("stripe");
    expect(def.default).toBe("stripe");
    expect(def.scopes).toEqual(["platform"]);
  });

  it("an unset, unknown or unreadable stored value answers stripe", () => {
    for (const stored of [undefined, null, "", "paypal", 1, {}, ["figentra_pay"]])
      expect(effectivePaymentProcessor(stored), String(stored)).toBe("stripe");
    expect(effectivePaymentProcessor("stripe")).toBe("stripe");
  });
});

describe("Figentra Pay is refused while readiness is off", () => {
  it("records the four 17 Nov conditions, every one unmet", () => {
    expect(FIGENTRA_PAY_CONDITIONS).toEqual([
      "live",
      "provenAgainstProviderTestEnvironment",
      "signsInAcrossRepositories",
      "collectsPlatformFee",
    ]);
    for (const c of FIGENTRA_PAY_CONDITIONS) expect(FIGENTRA_PAY_READINESS[c], c).toBe(false);
    expect(figentraPayReady()).toBe(false);
    expect(unmetFigentraPayConditions()).toEqual([...FIGENTRA_PAY_CONDITIONS]);
  });

  it("the setting refuses to store figentra_pay, and accepts stripe", () => {
    expect(def.validate!("figentra_pay", { parent: null })).toBe(FIGENTRA_PAY_NOT_READY);
    expect(def.validate!("stripe", { parent: null })).toBeNull();
    expect(def.validate!("paypal", { parent: null })).not.toBeNull();
  });

  it("a stored figentra_pay is read back as stripe", () => {
    expect(effectivePaymentProcessor("figentra_pay")).toBe("stripe");
  });

  it("stays refused while any single condition is unmet", () => {
    for (const c of FIGENTRA_PAY_CONDITIONS) {
      const one = { ...ALL_MET, [c]: false };
      expect(paymentProcessorProblem("figentra_pay", one), c).toBe(FIGENTRA_PAY_NOT_READY);
      expect(effectivePaymentProcessor("figentra_pay", one), c).toBe("stripe");
      expect(unmetFigentraPayConditions(one)).toEqual([c]);
    }
  });

  it("is allowed only when all four are met", () => {
    expect(figentraPayReady(ALL_MET)).toBe(true);
    expect(paymentProcessorProblem("figentra_pay", ALL_MET)).toBeNull();
    expect(effectivePaymentProcessor("figentra_pay", ALL_MET)).toBe("figentra_pay");
  });
});

describe("operator-only and audited", () => {
  it("is an operator-only platform value (settings write: platform_config, second factor, reason, operator trail)", () => {
    expect(def.operatorOnly).toBe(true);
    expect(def.scopes).not.toContain("tenant");
    expect(def.scopes).not.toContain("node");
    expect(def.scopes).not.toContain("user");
    expect(def.permission).toEqual({});
    expect(def.sensitivity).toBe("public");
  });
});

describe("the selection routes payments through the chosen adapter", () => {
  const charge = { amountMinor: 52_500, currency: "AED", idempotencyKey: "k1" };

  it("Figentra Pay selected (readiness met): the charge goes to Figentra Pay, Stripe is never built", async () => {
    const stripe = processorFake("stripe");
    const pay = processorFake("figentra_pay");
    let stripeBuilt = false;
    const provider = adapterFor(effectivePaymentProcessor("figentra_pay", ALL_MET), {
      stripe: () => {
        stripeBuilt = true;
        return stripe.impl;
      },
      figentraPay: () => pay.impl,
    });
    const intent = await provider.createPaymentIntent(charge);
    expect(intent.id).toBe("pi_figentra_pay_k1");
    pay.assertSent({ method: "createPaymentIntent" });
    expect(pay.sent()).toHaveLength(1);
    expect(stripe.sent()).toHaveLength(0);
    expect(stripeBuilt).toBe(false);
  });

  it("Figentra Pay stored while readiness is off: the charge stays on Stripe", async () => {
    const stripe = processorFake("stripe");
    const pay = processorFake("figentra_pay");
    let payBuilt = false;
    const provider = adapterFor(effectivePaymentProcessor("figentra_pay"), {
      stripe: () => stripe.impl,
      figentraPay: () => {
        payBuilt = true;
        return pay.impl;
      },
    });
    expect((await provider.createPaymentIntent(charge)).id).toBe("pi_stripe_k1");
    expect(stripe.sent()).toHaveLength(1);
    expect(pay.sent()).toHaveLength(0);
    expect(payBuilt).toBe(false);
  });

  it("the default routes to Stripe", async () => {
    const stripe = processorFake("stripe");
    const pay = processorFake("figentra_pay");
    const provider = adapterFor(effectivePaymentProcessor(undefined), {
      stripe: () => stripe.impl,
      figentraPay: () => pay.impl,
    });
    await provider.createPaymentIntent(charge);
    expect(stripe.sent().map((c) => c.method)).toEqual(["createPaymentIntent"]);
    expect(pay.sent()).toHaveLength(0);
  });
});
