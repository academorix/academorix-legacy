import { describe, expect, it } from "vitest";

import {
  assertResponseLivemode,
  checkEventLivemode,
  checkStripeKey,
  stripeKeyKind,
} from "../stripe-mode";

const ENVS = {
  local: { name: "local", type: "development", cloud: "local" },
  test: { name: "test", type: "test", cloud: "local" },
  preview: { name: "pr42", type: "ephemeral", cloud: "encore" },
  dev: { name: "dev", type: "development", cloud: "encore" },
  staging: { name: "staging", type: "development", cloud: "encore" },
  // Encore Cloud calls a non-ephemeral cloud environment "production": staging must stay non-live.
  stagingProdTyped: { name: "staging", type: "production", cloud: "encore" },
  stagingProdTypedAws: { name: "staging-aws", type: "production", cloud: "aws" },
  stagingEuProdTyped: { name: "Staging-EU", type: "production", cloud: "encore" },
  stagingAws: { name: "staging-aws", type: "development", cloud: "aws" },
  production: { name: "production", type: "production", cloud: "encore" },
  prodAws: { name: "production-aws", type: "production", cloud: "aws" },
};
const NON_PROD = [
  "local",
  "test",
  "preview",
  "dev",
  "staging",
  "stagingProdTyped",
  "stagingAws",
] as const;
const PROD = ["production", "prodAws"] as const;
const LIVE = ["sk_live_sentinel-x-never-printed", "rk_live_sentinel-x-never-printed"];
const TEST = ["sk_test_sentinel-x-never-printed", "rk_test_sentinel-x-never-printed"];

describe("stripe key guard: environment kind x key kind", () => {
  it("kinds come from the prefix only", () => {
    expect(stripeKeyKind(LIVE[0]!)).toBe("live");
    expect(stripeKeyKind(TEST[1]!)).toBe("test");
    expect(stripeKeyKind("sentinel-other")).toBeNull();
  });
  for (const e of NON_PROD) {
    it(`${e}: test key accepted, live key refused`, () => {
      for (const k of TEST) expect(checkStripeKey(k, "primary", ENVS[e]).ok).toBe(true);
      for (const k of LIVE) {
        const v = checkStripeKey(k, "primary", ENVS[e]);
        expect(v.ok).toBe(false);
        expect(v.ok ? "" : v.reason).toBe("live_outside_production");
      }
    });
  }
  for (const e of PROD) {
    it(`${e}: live key accepted, test key refused`, () => {
      for (const k of LIVE) expect(checkStripeKey(k, "primary", ENVS[e]).ok).toBe(true);
      for (const k of TEST) {
        const v = checkStripeKey(k, "primary", ENVS[e]);
        expect(v.ok).toBe(false);
        expect(v.ok ? "" : v.reason).toBe("test_in_production");
      }
    });
  }
  it("an unrecognised key is refused everywhere, and no message carries the value", () => {
    for (const e of Object.values(ENVS)) {
      const v = checkStripeKey("sentinel-weird-never-printed", "primary", e);
      expect(v.ok).toBe(false);
      expect(v.ok ? "" : v.message).not.toContain("sentinel");
    }
    for (const e of Object.values(ENVS))
      for (const k of LIVE) {
        const v = checkStripeKey(k, "primary", e);
        expect(v.ok ? "" : v.message).not.toContain("sentinel");
      }
  });
  it("the sandbox key is test-only in every environment, production included", () => {
    for (const e of Object.values(ENVS)) {
      expect(checkStripeKey(TEST[0]!, "sandbox", e).ok).toBe(true);
      expect(checkStripeKey(LIVE[0]!, "sandbox", e).ok).toBe(false);
    }
  });
});

describe("stripe livemode", () => {
  it("events: live only in production; test-mode in production only from the sandbox endpoint", () => {
    for (const e of NON_PROD) {
      expect(checkEventLivemode(true, {}, ENVS[e]).ok, e).toBe(false);
      expect(checkEventLivemode(false, {}, ENVS[e]).ok, e).toBe(true);
    }
    for (const e of PROD) {
      expect(checkEventLivemode(true, {}, ENVS[e]).ok, e).toBe(true);
      expect(checkEventLivemode(false, {}, ENVS[e]).ok, e).toBe(false);
      expect(checkEventLivemode(undefined, {}, ENVS[e]).ok, e).toBe(false);
      expect(checkEventLivemode(false, { signedByTest: true }, ENVS[e]).ok, e).toBe(true);
    }
  });
  it("responses: livemode must match the key and the environment", () => {
    const fail = () => new Error("refused");
    expect(() =>
      assertResponseLivemode({ id: "pi_1", livemode: true }, "live", fail, ENVS.production),
    ).not.toThrow();
    expect(() =>
      assertResponseLivemode({ id: "pi_1", livemode: false }, "live", fail, ENVS.production),
    ).toThrow("refused");
    expect(() =>
      assertResponseLivemode({ id: "pi_1", livemode: false }, "test", fail, ENVS.production),
    ).not.toThrow();
    expect(() =>
      assertResponseLivemode({ id: "pi_1", livemode: true }, "test", fail, ENVS.production),
    ).toThrow("refused");
    expect(() =>
      assertResponseLivemode({ id: "pi_1", livemode: true }, "live", fail, ENVS.staging),
    ).toThrow("refused");
    expect(() =>
      assertResponseLivemode({ id: "pi_1", livemode: true }, "live", fail, ENVS.stagingProdTyped),
    ).toThrow("refused");
    expect(() => assertResponseLivemode({ data: [] }, "live", fail, ENVS.staging)).not.toThrow();
  });
});
