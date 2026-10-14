import { describe, expect, it } from "vitest";

import { IdentityError } from "./errors";
import { passkeyErrorName } from "./passkey-errors";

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
