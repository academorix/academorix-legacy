import { buildRegistry } from "@academorix/settings";
import { afterEach, describe, expect, it } from "vitest";

import { DEFINITION_FILES } from "../../../../../../platform/settings/src/modules/settings/functions/definitions.function";
import { STEP_UP_NUMBERS, stepUpNumberProblem } from "../../identity/functions/settings.function";
import { STEP_UP_CODE_RESEND_SECONDS, STEP_UP_CODE_SEND_LIMIT } from "../actions/step-up.action";
import { policyFrom, stepUpPolicy, stepUpPolicyForTest } from "../services/step-up-policy.service";

/*
 * The emailed step-up code's resend wait and send limit as platform settings (ID-D11, ACA-1447): the
 * seeds equal the constants in step-up.ts, the bounds are rules, and a stored value outside them reads
 * as the seed.
 */

afterEach(() => stepUpPolicyForTest(null));

describe("step-up code numbers", () => {
  it("the seeds are the constants step-up.ts has always used", () => {
    expect(STEP_UP_NUMBERS.resendSeconds.default).toBe(STEP_UP_CODE_RESEND_SECONDS);
    expect(STEP_UP_NUMBERS.sendLimit.default).toBe(STEP_UP_CODE_SEND_LIMIT.max);
  });

  it("every seed sits inside its own bounds", () => {
    for (const [name, n] of Object.entries(STEP_UP_NUMBERS)) {
      expect(n.default, name).toBeGreaterThanOrEqual(n.min);
      expect(n.default, name).toBeLessThanOrEqual(n.max);
    }
  });

  it("accepts a whole number inside the bounds, nothing else", () => {
    expect(stepUpNumberProblem("resendSeconds", 10)).toBeNull();
    expect(stepUpNumberProblem("resendSeconds", 300)).toBeNull();
    expect(stepUpNumberProblem("resendSeconds", 9)).not.toBeNull();
    expect(stepUpNumberProblem("resendSeconds", 301)).not.toBeNull();
    expect(stepUpNumberProblem("sendLimit", 0)).not.toBeNull();
    expect(stepUpNumberProblem("sendLimit", 11)).not.toBeNull();
    expect(stepUpNumberProblem("resendSeconds", 12.5)).not.toBeNull();
    expect(stepUpNumberProblem("resendSeconds", "30")).not.toBeNull();
    expect(stepUpNumberProblem("resendSeconds", null)).not.toBeNull();
  });

  it("reads a stored value inside its bounds and the seed for anything else", () => {
    expect(
      policyFrom({ "identity.stepUp.resendSeconds": 60, "identity.stepUp.sendLimit": 2 }),
    ).toEqual({ resendSeconds: 60, sendLimit: 2 });
    expect(
      policyFrom({ "identity.stepUp.resendSeconds": "x", "identity.stepUp.sendLimit": 0 }),
    ).toEqual({ resendSeconds: 30, sendLimit: 3 });
    expect(policyFrom({})).toEqual({ resendSeconds: 30, sendLimit: 3 });
  });

  it("the pin overrides what settings answer, and null reads them again", async () => {
    stepUpPolicyForTest({ sendLimit: 5 });
    expect(await stepUpPolicy()).toEqual({ resendSeconds: 30, sendLimit: 5 });
  });
});

describe("the settings in the registry", () => {
  const reg = buildRegistry(DEFINITION_FILES);
  for (const name of ["resendSeconds", "sendLimit"] as const) {
    it(`identity.stepUp.${name}: platform scope only, operator only, validated`, () => {
      const d = reg[`identity.stepUp.${name}`]!;
      expect(d.scopes).toEqual(["platform"]);
      expect(d.operatorOnly).toBe(true);
      expect(d.default).toBe(STEP_UP_NUMBERS[name].default);
      const { min, max } = STEP_UP_NUMBERS[name];
      expect(d.validate!(min, { parent: null })).toBeNull();
      expect(d.validate!(max, { parent: null })).toBeNull();
      expect(d.validate!(min - 1, { parent: null })).not.toBeNull();
      expect(d.validate!(max + 1, { parent: null })).not.toBeNull();
    });
  }
});
