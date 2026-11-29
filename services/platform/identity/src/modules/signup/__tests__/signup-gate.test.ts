import { SIGNUP_INVITE_ONLY_SETTING_KEY } from "@academorix/domain";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { settings } from "~encore/clients";

import type * as EnvConfigModule from "../../../../../../lib/env-config";
import { SIGNUP_LIMITS, SIGNUP_STATUS_LIMITS } from "../actions/signup";
import { signupAllowed, withSignupAllowed } from "../services/signup-gate";
import { forgetSignupPolicy } from "../actions/signup-policy";

/*
 * The sign-up gate. Sign-up is open in every environment by default (ACA-2170, owner decision 23
 * Nov); since ACA-2135 "invite-only" is the Ops-global setting `signup.inviteOnly` (OFF by
 * default), and `envConfig().signupOpen` is only the local / test sandbox override
 * (../signup-policy.ts). These tests point `envConfig()` at the real staging-shaped and
 * production-shaped configurations (no sandbox override) and answer the setting read with
 * `env.inviteOnly`, so the gate's own path is proved: config → the setting → the answer. Invites
 * (`withSignupAllowed`) work in either mode, and the sign-up rate limits are pinned at their
 * existing values. The real setting is flipped end to end in ./signup-policy.test.ts. Needs the
 * Encore runtime (`encore test`: the gate's module reaches the database).
 */

const env = vi.hoisted(() => ({
  name: "staging" as "staging" | "production",
  inviteOnly: false,
}));

vi.mock("../../../../../../lib/env-config", async (importOriginal) => {
  const real = await importOriginal<typeof EnvConfigModule>();
  return {
    ...real,
    envConfig: () => real.configFor(env.name, "https://example-academorix-abcd.encr.app/"),
  };
});

const K = SIGNUP_INVITE_ONLY_SETTING_KEY;
let read: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  env.name = "staging";
  env.inviteOnly = false;
  forgetSignupPolicy();
  read = vi
    .spyOn(settings, "platformValues")
    .mockImplementation(async () => ({ values: { [K]: env.inviteOnly } }) as never);
});

afterEach(() => {
  read.mockRestore();
  forgetSignupPolicy();
});

describe("signupAllowed", () => {
  it("is open with a staging-shaped configuration", async () => {
    env.name = "staging";
    expect(await signupAllowed()).toBe(true);
    // No sandbox override there: the Ops setting (off by default) decided.
    expect(read).toHaveBeenCalled();
  });

  it("is open with a production-shaped configuration", async () => {
    env.name = "production";
    expect(await signupAllowed()).toBe(true);
    expect(read).toHaveBeenCalled();
  });

  it("still honours a closed configuration, and invites still pass it", async () => {
    env.name = "production";
    env.inviteOnly = true;
    expect(await signupAllowed()).toBe(false);
    await withSignupAllowed(async () => {
      expect(await signupAllowed()).toBe(true);
    });
    // The invitation's allowance does not outlive the awaited call.
    expect(await signupAllowed()).toBe(false);
  });

  it("an invite's account creation also passes while open", async () => {
    env.name = "production";
    await withSignupAllowed(async () => {
      expect(await signupAllowed()).toBe(true);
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
