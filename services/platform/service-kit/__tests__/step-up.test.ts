import { errorCodeOf } from "@academorix/domain";
import { describe, expect, it } from "vitest";

import type { SecondFactor } from "../auth-data";

import {
  emailedCodeCounts,
  freshWindowMs,
  hasFresh,
  hasFreshSecondFactor,
  hasFreshStrongSecondFactor,
  requireFreshSecondFactor,
  requireFresh,
  requireFreshStrongSecondFactor,
  STEP_UP_MAX_AGE_MS,
} from "../step-up";

describe("hasFreshSecondFactor", () => {
  const now = Date.parse("2026-10-22T10:00:00Z");
  const ago = (ms: number) => new Date(now - ms).toISOString();

  it("accepts a factor proved within the window", () => {
    expect(hasFreshSecondFactor({ secondFactorAt: ago(60_000) }, now)).toBe(true);
  });

  it("refuses a stale, missing, malformed or far-future factor", () => {
    expect(hasFreshSecondFactor({ secondFactorAt: ago(STEP_UP_MAX_AGE_MS + 1) }, now)).toBe(false);
    expect(hasFreshSecondFactor({ secondFactorAt: null }, now)).toBe(false);
    expect(hasFreshSecondFactor({}, now)).toBe(false);
    expect(hasFreshSecondFactor({ secondFactorAt: "not a date" }, now)).toBe(false);
    expect(hasFreshSecondFactor({ secondFactorAt: ago(-5 * 60_000) }, now)).toBe(false);
  });

  it("never counts inside an Impersonation Session", () => {
    const actingFor = {
      operatorUserID: "usr_x",
      operatorName: "Op",
      grantID: "sag_x",
      grantScope: "academy",
      sessionID: "ims_x",
      special: false,
      expiresAt: ago(-60_000),
    };
    expect(hasFreshSecondFactor({ secondFactorAt: ago(1_000), actingFor }, now)).toBe(false);
  });
});

describe("the strong step-up (closing the academy; an ownership transfer must use it when built)", () => {
  const now = Date.parse("2026-10-22T10:00:00Z");
  const ago = (ms: number) => new Date(now - ms).toISOString();
  const never = async () => {
    throw new Error("identity must not be asked when the factor is already strong");
  };
  const stamp = (secondFactor: "totp" | "backup_code" | "passkey" | "email_code" | null) => ({
    secondFactor,
    secondFactorAt: new Date().toISOString(),
    actingFor: null,
  });
  const reason = (e: unknown) =>
    errorCodeOf(typeof e === "object" && e !== null ? Reflect.get(e, "details") : undefined);

  it("counts an authenticator code, a backup code and a passkey, not a code sent by email", () => {
    for (const f of ["totp", "backup_code", "passkey"] as const)
      expect(hasFreshStrongSecondFactor({ ...stamp(f), secondFactorAt: ago(1_000) }, now)).toBe(
        true,
      );
    expect(
      hasFreshStrongSecondFactor({ ...stamp("email_code"), secondFactorAt: ago(1_000) }, now),
    ).toBe(false);
    expect(hasFreshStrongSecondFactor({ ...stamp(null), secondFactorAt: ago(1_000) }, now)).toBe(
      false,
    );
    expect(
      hasFreshStrongSecondFactor(
        { ...stamp("totp"), secondFactorAt: ago(STEP_UP_MAX_AGE_MS + 1) },
        now,
      ),
    ).toBe(false);
  });

  it("passes a fresh strong factor without asking identity", async () => {
    for (const f of ["totp", "backup_code", "passkey"] as const)
      await expect(requireFreshStrongSecondFactor(stamp(f), never)).resolves.toBeUndefined();
  });

  it("refuses a code sent by email, whoever is asking", async () => {
    const none = await requireFreshStrongSecondFactor(stamp("email_code"), async () => ({
      enrolled: false,
    })).catch((e: unknown) => e);
    expect(reason(none)).toBe("step_up_authenticator_required");
    const has = await requireFreshStrongSecondFactor(stamp("email_code"), async () => ({
      enrolled: true,
    })).catch((e: unknown) => e);
    expect(reason(has)).toBe("step_up_required");
  });

  it("a member with a factor and no fresh proof is asked to prove it; one with none is told to turn one on", async () => {
    const old = { secondFactor: "totp", secondFactorAt: ago(0), actingFor: null } as const;
    const stale = { ...old, secondFactorAt: new Date(Date.now() - 3_600_000).toISOString() };
    expect(
      reason(
        await requireFreshStrongSecondFactor(stale, async () => ({ enrolled: true })).catch(
          (e: unknown) => e,
        ),
      ),
    ).toBe("step_up_required");
    expect(
      reason(
        await requireFreshStrongSecondFactor(
          { secondFactor: null, secondFactorAt: null, actingFor: null },
          async () => ({ enrolled: false }),
        ).catch((e: unknown) => e),
      ),
    ).toBe("step_up_authenticator_required");
  });

  it("is still a refusal when identity cannot answer, and inside an Impersonation Session", async () => {
    const failing = async () => {
      throw new Error("down");
    };
    expect(
      reason(await requireFreshStrongSecondFactor(stamp("email_code"), failing).catch((e) => e)),
    ).toBe("step_up_required");
    const actingFor = {
      operatorUserID: "usr_x",
      operatorName: "Op",
      grantID: "sag_x",
      grantScope: "academy",
      sessionID: "ims_x",
      special: false,
      expiresAt: ago(-60_000),
    };
    expect(
      reason(
        await requireFreshStrongSecondFactor({ ...stamp("totp"), actingFor }, never).catch(
          (e) => e,
        ),
      ),
    ).toBe("step_up_required");
  });

  it("leaves the site editor's emailed code working: requireFreshSecondFactor is unchanged", () => {
    expect(() => requireFreshSecondFactor(stamp("email_code"))).not.toThrow();
    expect(() => requireFreshSecondFactor({ secondFactorAt: null, actingFor: null })).toThrow();
  });
});

describe("requireFresh(kind, window): one contract for every act (ACA-2769)", () => {
  const now = Date.parse("2026-11-29T10:00:00Z");
  const ago = (ms: number) => new Date(now - ms).toISOString();
  const member = (secondFactor: SecondFactor | null, msAgo = 1_000) => ({
    secondFactor,
    secondFactorAt: ago(msAgo),
    actingFor: null,
  });
  const reasonOf = async (p: Promise<void>) =>
    p.then(
      () => "ok",
      (e: unknown) =>
        errorCodeOf(typeof e === "object" && e !== null ? Reflect.get(e, "details") : undefined),
    );
  const enrolled = (v: boolean) => async () => ({ enrolled: v });

  it("a strong act takes an authenticator code, a backup code or a passkey, never the emailed code", async () => {
    for (const f of ["totp", "backup_code", "passkey"] as const)
      expect(await reasonOf(requireFresh(member(f), "strong", { now }))).toBe("ok");
    expect(await reasonOf(requireFresh(member("email_code"), "strong", { now }))).toBe(
      "step_up_required",
    );
    expect(
      await reasonOf(
        requireFresh(member("email_code"), "strong", { now, enrolled: enrolled(false) }),
      ),
    ).toBe("step_up_authenticator_required");
  });

  it("a member's standard act takes the emailed code too", async () => {
    for (const f of ["totp", "backup_code", "passkey", "email_code"] as const)
      expect(await reasonOf(requireFresh(member(f), "standard", { now }))).toBe("ok");
  });

  it("an operator, an official or a realm with its factor due never confirms with the emailed code", async () => {
    const barred = [
      { ...member("email_code"), operator: true },
      { ...member("email_code"), principal: "authority" as const },
      { ...member("email_code"), realmFactorDue: true },
    ];
    for (const a of barred) {
      expect(emailedCodeCounts(a, "standard")).toBe(false);
      expect(hasFresh(a, "standard", { now })).toBe(false);
      expect(await reasonOf(requireFresh(a, "standard", { now, enrolled: enrolled(false) }))).toBe(
        "step_up_authenticator_required",
      );
      expect(await reasonOf(requireFresh(a, "standard", { now, enrolled: enrolled(true) }))).toBe(
        "step_up_required",
      );
    }
    // A strong factor still works for them; a label-less proof does not.
    expect(hasFresh({ ...member("passkey"), operator: true }, "standard", { now })).toBe(true);
    expect(hasFresh({ ...member(null), operator: true }, "standard", { now })).toBe(false);
  });

  it("the window: 10 minutes by default; the act's or the realm's shorter window wins; never past an hour", () => {
    expect(freshWindowMs({})).toBe(STEP_UP_MAX_AGE_MS);
    expect(freshWindowMs({}, 5)).toBe(5 * 60_000);
    expect(freshWindowMs({ stepUpMinutes: 3 }, 5)).toBe(3 * 60_000);
    expect(freshWindowMs({ stepUpMinutes: 30 })).toBe(30 * 60_000);
    expect(freshWindowMs({ stepUpMinutes: 600 })).toBe(60 * 60_000);
    expect(freshWindowMs({}, 600)).toBe(10 * 60_000);
    expect(hasFresh(member("totp", 4 * 60_000), "strong", { now, windowMinutes: 5 })).toBe(true);
    expect(hasFresh(member("totp", 6 * 60_000), "strong", { now, windowMinutes: 5 })).toBe(false);
  });

  it("refuses a stale proof, a proof from the future and an Impersonation Session", async () => {
    expect(hasFresh(member("totp", STEP_UP_MAX_AGE_MS + 1), "standard", { now })).toBe(false);
    expect(hasFresh(member("totp", -5 * 60_000), "standard", { now })).toBe(false);
    expect(hasFresh(member(null), "strong", { now })).toBe(false);
    const actingFor = {
      operatorUserID: "usr_x",
      operatorName: "Op",
      grantID: "sag_x",
      grantScope: "academy",
      sessionID: "ims_x",
      special: false,
      expiresAt: ago(-60_000),
    };
    const never = async () => {
      throw new Error("not asked inside a support session");
    };
    expect(
      await reasonOf(
        requireFresh({ ...member("totp"), actingFor }, "strong", { now, enrolled: never }),
      ),
    ).toBe("step_up_required");
  });

  it("is a refusal, never a pass, when identity cannot answer", async () => {
    const down = async () => {
      throw new Error("down");
    };
    expect(
      await reasonOf(requireFresh(member("email_code"), "strong", { now, enrolled: down })),
    ).toBe("step_up_required");
  });
});
