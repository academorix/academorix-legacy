import { describe, expect, it } from "vitest";

import { localAuthBiometricGate, type LocalAuthenticationLike } from "../index";

function fake(over: Partial<LocalAuthenticationLike> = {}): LocalAuthenticationLike {
  return {
    hasHardwareAsync: async () => true,
    isEnrolledAsync: async () => true,
    supportedAuthenticationTypesAsync: async () => [2],
    getEnrolledLevelAsync: async () => 3,
    authenticateAsync: async () => ({ success: true }),
    ...over,
  };
}

describe("localAuthBiometricGate", () => {
  it("reports Face ID when facial recognition is enrolled", async () => {
    expect(await localAuthBiometricGate(fake()).available()).toBe("face");
  });

  it("falls back to the device passcode when no biometric is enrolled", async () => {
    const gate = localAuthBiometricGate(
      fake({ isEnrolledAsync: async () => false, getEnrolledLevelAsync: async () => 1 }),
    );
    expect(await gate.available()).toBe("device_credential");
  });

  it("reports none when nothing is set up", async () => {
    const gate = localAuthBiometricGate(
      fake({ hasHardwareAsync: async () => false, getEnrolledLevelAsync: async () => 0 }),
    );
    expect(await gate.available()).toBe("none");
  });

  it("maps a successful prompt to ok", async () => {
    const gate = localAuthBiometricGate(fake());
    expect(await gate.authenticate({ reason: "payment", prompt: "Confirm payment" })).toEqual({
      ok: true,
    });
  });

  it("maps cancel, lockout and unknown errors", async () => {
    const withError = (error: string) =>
      localAuthBiometricGate(fake({ authenticateAsync: async () => ({ success: false, error }) }));
    const run = (error: string) =>
      withError(error).authenticate({ reason: "unlock", prompt: "Unlock" });
    expect(await run("user_cancel")).toEqual({ ok: false, reason: "cancelled" });
    expect(await run("lockout")).toEqual({ ok: false, reason: "lockout" });
    expect(await run("authentication_failed")).toEqual({ ok: false, reason: "failed" });
  });

  it("hides the passcode fallback only when allowPasscode is false", async () => {
    const seen: unknown[] = [];
    const gate = localAuthBiometricGate(
      fake({
        authenticateAsync: async (o) => {
          seen.push(o.disableDeviceFallback);
          return { success: true };
        },
      }),
    );
    await gate.authenticate({ reason: "unlock", prompt: "Unlock" });
    await gate.authenticate({ reason: "unlock", prompt: "Unlock", allowPasscode: false });
    expect(seen).toEqual([undefined, true]);
  });

  it("treats a thrown native error as unavailable", async () => {
    const gate = localAuthBiometricGate(
      fake({
        authenticateAsync: async () => {
          throw new Error("no module");
        },
      }),
    );
    expect(await gate.authenticate({ reason: "unlock", prompt: "Unlock" })).toEqual({
      ok: false,
      reason: "unavailable",
    });
  });
});
