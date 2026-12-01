import { describe, expect, it } from "vitest";

import { IdentityError } from "../errors";
import { isPasskeyCancel, passkeyErrorName } from "../passkey-errors";

describe("passkeyErrorName", () => {
  it("maps SimpleWebAuthn codes kept by Better Auth back to the WebAuthn name", () => {
    const e = (detail: string) => new IdentityError("unknown", "x", detail);
    expect(passkeyErrorName(e("ERROR_INVALID_RP_ID"))).toBe("SecurityError");
    expect(passkeyErrorName(e("ERROR_INVALID_DOMAIN"))).toBe("SecurityError");
    expect(passkeyErrorName(e("ERROR_AUTHENTICATOR_PREVIOUSLY_REGISTERED"))).toBe(
      "InvalidStateError",
    );
    expect(passkeyErrorName(e("ERROR_CEREMONY_ABORTED"))).toBe("AbortError");
    expect(passkeyErrorName(e("AUTH_CANCELLED"))).toBe("NotAllowedError");
  });

  it("reads a raw DOMException name, and says unknown otherwise", () => {
    expect(passkeyErrorName({ name: "NotAllowedError", message: "timed out" })).toBe(
      "NotAllowedError",
    );
    expect(passkeyErrorName(new Error("The operation is insecure. SecurityError"))).toBe(
      "SecurityError",
    );
    expect(passkeyErrorName(new IdentityError("network"))).toBe("UnknownError");
  });
});

describe("isPasskeyCancel (ui.md 5g.8: a closed system prompt is not an error)", () => {
  it("a closed, cancelled or timed-out prompt is a cancel", () => {
    expect(isPasskeyCancel("NotAllowedError")).toBe(true);
    expect(isPasskeyCancel("AbortError")).toBe(true);
    expect(
      isPasskeyCancel(passkeyErrorName({ name: "NotAllowedError", message: "timed out" })),
    ).toBe(true);
  });

  it("every other end is a real failure", () => {
    for (const name of [
      "SecurityError",
      "InvalidStateError",
      "NotSupportedError",
      "UnknownError",
    ] as const)
      expect(isPasskeyCancel(name)).toBe(false);
  });
});
