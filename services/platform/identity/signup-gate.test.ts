import { beforeEach, describe, expect, it, vi } from "vitest";

import type * as EnvConfigModule from "../../lib/env-config";
import { SIGNUP_LIMITS, SIGNUP_STATUS_LIMITS } from "./signup";
import { signupAllowed, withSignupAllowed } from "./signup-gate";

/*
 * The sign-up gate (ACA-2170, owner decision 23 Nov): sign-up is open in every environment. The
 * gate reads `envConfig()`, which these tests point at the real staging-shaped and
 * production-shaped configurations. Invites (`withSignupAllowed`) work in either mode, and the
 * sign-up rate limits are pinned at their existing values. Needs the Encore runtime
 * (`encore test`: the gate's module reaches the database).
 */

const env = vi.hoisted(() => ({ name: "staging" as "staging" | "production", closed: false }));

vi.mock("../../lib/env-config", async (importOriginal) => {
  const real = await importOriginal<typeof EnvConfigModule>();
  return {
    ...real,
    envConfig: () => {
      const c = real.configFor(env.name, "https://example-academorix-abcd.encr.app/");
      return env.closed ? { ...c, signupOpen: false } : c;
    },
  };
});

beforeEach(() => {
  env.name = "staging";
  env.closed = false;
});

describe("signupAllowed", () => {
  it("is open with a staging-shaped configuration", () => {
    env.name = "staging";
    expect(signupAllowed()).toBe(true);
  });

  it("is open with a production-shaped configuration", () => {
    env.name = "production";
    expect(signupAllowed()).toBe(true);
  });

  it("still honours a closed configuration, and invites still pass it", async () => {
    env.name = "production";
    env.closed = true;
    expect(signupAllowed()).toBe(false);
    await withSignupAllowed(async () => {
      expect(signupAllowed()).toBe(true);
    });
    // The invitation's allowance does not outlive the awaited call.
    expect(signupAllowed()).toBe(false);
  });

  it("an invite's account creation also passes while open", async () => {
    env.name = "production";
    await withSignupAllowed(async () => {
      expect(signupAllowed()).toBe(true);
    });
  });
});

describe("sign-up rate limits are unchanged", () => {
  it("pins the per-network and per-address limits", () => {
    expect(SIGNUP_LIMITS).toEqual({
      ip: { bucket: "signup-ip", max: 20, windowMs: 3_600_000 },
      email: { bucket: "signup-email", max: 5, windowMs: 3_600_000 },
    });
    expect(SIGNUP_STATUS_LIMITS).toEqual({
      ip: { bucket: "signup-status-ip", max: 1_200, windowMs: 3_600_000 },
      claim: { bucket: "signup-status-claim", max: 600, windowMs: 3_600_000 },
    });
  });
});
