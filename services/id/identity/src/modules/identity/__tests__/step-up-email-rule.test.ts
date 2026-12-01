import { describe, expect, it, vi } from "vitest";

import {
  EMAIL_STEP_UP_FOR_ENROLLED_FLAG,
  emailCodeOffered,
  emailStepUpAllowed,
  emailStepUpFlagOn,
  emailUnlockEscape,
} from "../actions/step-up-email-rule";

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

/*
 * CTO ruling (30 Nov, ACA-2901 vs ACA-2765): the server accepts what the choice lists, per action.
 * The lock screen's escape: a passkey-only member may UNLOCK their own locked session with the
 * emailed code whatever the flag; a step-up for a sensitive action stays under the flag; operators
 * keep the refusal.
 */
describe("the lock screen's escape (CTO ruling 30 Nov)", () => {
  const passkeyOnly = { ...member, enrolled: true, passkeyOnly: true };
  const totpMember = { ...member, enrolled: true, passkeyOnly: false };
  const flag = (on: boolean) => vi.fn(async () => on);

  it("ruling: a passkey-only member is offered and accepted the emailed code on the lock screen, flag off", async () => {
    const read = flag(false);
    // GET /identity/me/security's unlock answer: yes, and the flag is not even read.
    expect(await emailCodeOffered({ ...passkeyOnly, unlocking: true }, read)).toBe(true);
    expect(read).not.toHaveBeenCalled();
    // The send and the confirm endpoints accept it (the same rule, flag off).
    expect(emailStepUpAllowed({ ...passkeyOnly, unlocking: true, forEnrolled: false })).toBe(true);
    expect(emailUnlockEscape({ passkeyOnly: true, unlocking: true })).toBe(true);
  });

  it("ruling: a TOTP member is offered no emailed code on the lock screen (flag off)", async () => {
    expect(await emailCodeOffered({ ...totpMember, unlocking: true }, flag(false))).toBe(false);
    expect(emailStepUpAllowed({ ...totpMember, unlocking: true, forEnrolled: false })).toBe(false);
    // A passkey AND an app is not passkey-only: the app is the way out.
    expect(emailUnlockEscape({ passkeyOnly: false, unlocking: true })).toBe(false);
  });

  it("ruling: an operator is refused, on the lock screen too, flag or not", async () => {
    for (const forEnrolled of [true, false]) {
      expect(
        emailStepUpAllowed({
          ...passkeyOnly,
          operator: true,
          unlocking: true,
          forEnrolled,
        }),
      ).toBe(false);
      expect(
        await emailCodeOffered(
          { ...passkeyOnly, operator: true, unlocking: true },
          flag(forEnrolled),
        ),
      ).toBe(false);
    }
    // A realm's due factor or an authority stays refused on the lock screen too.
    expect(
      emailStepUpAllowed({ ...passkeyOnly, barred: true, unlocking: true, forEnrolled: true }),
    ).toBe(false);
  });

  it("ruling: a step-up with the flag off refuses the emailed code to an enrolled member", async () => {
    // Not unlocking: a "Confirm it's you" before a sensitive action.
    for (const who of [passkeyOnly, totpMember]) {
      expect(emailStepUpAllowed({ ...who, unlocking: false, forEnrolled: false })).toBe(false);
      expect(await emailCodeOffered({ ...who, unlocking: false }, flag(false))).toBe(false);
    }
    // The flag on: the step-up allows it (ACA-2901 f1, development and staging).
    expect(emailStepUpAllowed({ ...passkeyOnly, unlocking: false, forEnrolled: true })).toBe(true);
  });
});
