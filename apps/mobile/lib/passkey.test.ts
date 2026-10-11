import { passkeyErrorName } from "@academorix/identity";
import { beforeEach, describe, expect, it, vi } from "vitest";

const native = vi.hoisted(() => ({
  modules: {} as Record<string, unknown>,
  create: vi.fn(),
  isSupported: vi.fn(() => true),
}));
vi.mock("react-native", () => ({ NativeModules: native.modules }));
vi.mock("react-native-passkey", () => ({
  Passkey: { create: native.create, isSupported: native.isSupported },
}));

import { nativePasskeyCeremony, passkeysSupported } from "./passkey";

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
});
