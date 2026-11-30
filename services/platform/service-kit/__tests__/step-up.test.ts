import { errorCodeOf } from "@academorix/domain";
import { describe, expect, it } from "vitest";

import {
  hasFreshSecondFactor,
  hasFreshStrongSecondFactor,
  requireFreshSecondFactor,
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
  const reason = (e: unknown) => errorCodeOf((e as { details?: unknown }).details);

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
