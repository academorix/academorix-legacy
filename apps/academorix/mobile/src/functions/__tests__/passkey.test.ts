import { passkeyErrorName } from "@academorix/identity";
import { beforeEach, describe, expect, it, vi } from "vitest";

const native = vi.hoisted(() => ({
  modules: {} as Record<string, unknown>,
  create: vi.fn(),
  get: vi.fn(),
  isSupported: vi.fn(() => true),
}));
vi.mock("react-native", () => ({ NativeModules: native.modules }));
vi.mock("react-native-passkey", () => ({
  Passkey: { create: native.create, get: native.get, isSupported: native.isSupported },
}));

import {
  nativePasskeyAssertion,
  nativePasskeyCeremony,
  passkeysSupported,
  shouldNudgePasskey,
} from "../passkey.function";

describe("native passkey ceremony", () => {
  beforeEach(() => {
    for (const k of Object.keys(native.modules)) delete native.modules[k];
    native.create.mockReset();
  });

  it("is unsupported when the build has no native module", () => {
    expect(passkeysSupported()).toBe(false);
    native.modules["Passkey"] = {};
    expect(passkeysSupported()).toBe(true);
  });

  it("passes the options through and returns the platform's response", async () => {
    native.create.mockResolvedValue({ id: "cred", response: { clientDataJSON: "x" } });
    await expect(nativePasskeyCeremony({ challenge: "c" })).resolves.toEqual({
      id: "cred",
      response: { clientDataJSON: "x" },
    });
    expect(native.create).toHaveBeenCalledWith({ challenge: "c" });
  });

  it("renames native errors to the WebAuthn names the apps explain", async () => {
    const cases: [string, string][] = [
      ["UserCancelled", "NotAllowedError"],
      ["CredentialAlreadyExists", "InvalidStateError"],
      ["BadConfiguration", "SecurityError"],
      ["NotSupported", "NotSupportedError"],
      ["RequestFailed", "UnknownError"],
    ];
    for (const [code, name] of cases) {
      native.create.mockRejectedValueOnce({ error: code, message: "m" });
      const e = await nativePasskeyCeremony({}).catch((x: unknown) => x);
      expect(passkeyErrorName(e)).toBe(name);
    }
  });

  it("signs in through the platform sheet and treats a dismissed sheet as cancelled", async () => {
    native.get.mockResolvedValue({ id: "cred", response: { signature: "s" } });
    await expect(nativePasskeyAssertion({ challenge: "c" })).resolves.toEqual({
      id: "cred",
      response: { signature: "s" },
    });
    native.get.mockRejectedValueOnce({ error: "UserCancelled" });
    const e = await nativePasskeyAssertion({}).catch((x: unknown) => x);
    expect(passkeyErrorName(e)).toBe("NotAllowedError");
  });
});

describe("add-a-passkey nudge", () => {
  const ready = {
    lastMethod: "password",
    supported: true,
    passkeys: 0,
    dismissed: false,
    atHome: true,
  };
  it("offers a passkey only after a password sign-in, on home, with none yet", () => {
    expect(shouldNudgePasskey(ready)).toBe(true);
    expect(shouldNudgePasskey({ ...ready, lastMethod: "passkey" })).toBe(false);
    expect(shouldNudgePasskey({ ...ready, passkeys: 1 })).toBe(false);
    expect(shouldNudgePasskey({ ...ready, passkeys: undefined })).toBe(false);
    expect(shouldNudgePasskey({ ...ready, dismissed: true })).toBe(false);
    expect(shouldNudgePasskey({ ...ready, supported: false })).toBe(false);
    expect(shouldNudgePasskey({ ...ready, atHome: false })).toBe(false);
  });
});
