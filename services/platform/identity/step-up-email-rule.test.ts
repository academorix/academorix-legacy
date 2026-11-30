import { describe, expect, it } from "vitest";

import {
  EMAIL_STEP_UP_FOR_ENROLLED_FLAG,
  emailStepUpAllowed,
  emailStepUpFlagOn,
} from "./step-up-email-rule";

/*
 * The emailed step-up code (ACA-2901): who may use it, with the flag on and off. Pure; the
 * endpoints that apply it are covered in step-up.test.ts.
 */

const member = { operator: false, barred: false };

describe("emailed step-up code", () => {
  it("a member with no factor may always use it", () => {
    expect(emailStepUpAllowed({ ...member, enrolled: false, forEnrolled: false })).toBe(true);
    expect(emailStepUpAllowed({ ...member, enrolled: false, forEnrolled: true })).toBe(true);
  });

  it("a member with a passkey or an app only while the flag is on", () => {
    expect(emailStepUpAllowed({ ...member, enrolled: true, forEnrolled: false })).toBe(false);
    expect(emailStepUpAllowed({ ...member, enrolled: true, forEnrolled: true })).toBe(true);
  });

  it("never an operator, never while a realm's factor is due or for an authority, flag or not", () => {
    for (const enrolled of [true, false])
      for (const forEnrolled of [true, false]) {
        expect(emailStepUpAllowed({ operator: true, barred: false, enrolled, forEnrolled })).toBe(
          false,
        );
        expect(emailStepUpAllowed({ operator: false, barred: true, enrolled, forEnrolled })).toBe(
          false,
        );
      }
  });

  it("the flag is on only when the store says so", () => {
    expect(EMAIL_STEP_UP_FOR_ENROLLED_FLAG).toBe("identity.emailStepUpForEnrolled");
    expect(emailStepUpFlagOn({ on: true, source: "store" })).toBe(true);
    expect(emailStepUpFlagOn({ on: false, source: "store" })).toBe(false);
    // The catalogue default while the store can't answer is not a reading.
    expect(emailStepUpFlagOn({ on: true, source: "defaults" })).toBe(false);
  });
});
