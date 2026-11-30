import { describe, expect, it, vi } from "vitest";

import {
  EMAIL_STEP_UP_FOR_ENROLLED_FLAG,
  emailCodeOffered,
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

describe("the server's emailed-code answer (me/security emailCode, ACA-2901 f3)", () => {
  const flag = (on: boolean) => {
    const read = vi.fn(async () => on);
    return read;
  };

  it("an operator is never offered it, flag or not, and the flag is not read", async () => {
    for (const enrolled of [true, false])
      for (const on of [true, false]) {
        const read = flag(on);
        expect(await emailCodeOffered({ operator: true, barred: false, enrolled }, read)).toBe(
          false,
        );
        expect(read).not.toHaveBeenCalled();
      }
  });

  it("never while barred (a realm's factor due, an authority)", async () => {
    const read = flag(true);
    expect(await emailCodeOffered({ operator: false, barred: true, enrolled: true }, read)).toBe(
      false,
    );
    expect(await emailCodeOffered({ operator: false, barred: true, enrolled: false }, read)).toBe(
      false,
    );
    expect(read).not.toHaveBeenCalled();
  });

  it("a member with no factor: yes, without reading the flag", async () => {
    const read = flag(false);
    expect(await emailCodeOffered({ ...member, enrolled: false }, read)).toBe(true);
    expect(read).not.toHaveBeenCalled();
  });

  it("an enrolled member: the flag decides", async () => {
    expect(await emailCodeOffered({ ...member, enrolled: true }, flag(true))).toBe(true);
    expect(await emailCodeOffered({ ...member, enrolled: true }, flag(false))).toBe(false);
  });
});
