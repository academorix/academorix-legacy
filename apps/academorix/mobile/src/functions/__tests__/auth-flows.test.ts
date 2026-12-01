import { IdentityError } from "@academorix/identity";
import { describe, expect, it } from "vitest";

import { authErrorKey, looksLikeEmail } from "../auth-errors.function";
import { magicLinkPathOf } from "../magic-link.function";

const err = (code: ConstructorParameters<typeof IdentityError>[0], detail?: string) =>
  new IdentityError(code, undefined, detail);

describe("sign-in error wording", () => {
  it("never tells an unknown address from a wrong password", () => {
    expect(authErrorKey(err("invalid_credentials"), "password")).toBe(
      "mobile.auth.error.credentials",
    );
  });

  it("is quiet when a sheet was cancelled", () => {
    expect(authErrorKey(err("cancelled"), "social")).toBeNull();
    const dismissed = Object.assign(new Error("x"), { name: "NotAllowedError" });
    expect(authErrorKey(dismissed, "passkey")).toBeNull();
  });

  it("words each server code", () => {
    expect(authErrorKey(err("rate_limited"), "lookup")).toBe("mobile.auth.error.rateLimited");
    expect(authErrorKey(err("network"), "magic_link")).toBe("mobile.auth.error.network");
    expect(authErrorKey(err("link_expired"), "magic_link")).toBe("mobile.auth.error.linkExpired");
    expect(authErrorKey(err("console_only"), "password")).toBe("mobile.auth.error.consoleOnly");
    expect(authErrorKey(err("invalid_credentials"), "social")).toBe(
      "mobile.auth.error.socialNoAccount",
    );
    expect(authErrorKey(err("unauthenticated"), "passkey")).toBe("mobile.auth.error.passkey");
    expect(authErrorKey(err("method_unavailable"), "passkey")).toBe(
      "mobile.security.passkeyNotConfigured",
    );
    expect(authErrorKey(err("unknown", "invalid_argument"), "lookup")).toBe(
      "mobile.auth.error.email",
    );
    expect(authErrorKey(new Error("boom"), "password")).toBe("mobile.auth.error.generic");
  });

  it("checks the address shape", () => {
    expect(looksLikeEmail(" sara@example.com ")).toBe(true);
    expect(looksLikeEmail("sara@example")).toBe(false);
    expect(looksLikeEmail("sara example.com")).toBe(false);
  });
});

describe("magic-link universal link", () => {
  it("routes /auth/magic to the app screen with the token", () => {
    expect(magicLinkPathOf("/auth/magic?token=abc_123")).toBe("/magic-link?token=abc_123");
    expect(magicLinkPathOf("https://academorix.com/auth/magic?token=t-1")).toBe(
      "/magic-link?token=t-1",
    );
    expect(magicLinkPathOf("/ar/auth/magic?token=x")).toBe("/magic-link?token=x");
    expect(magicLinkPathOf("/auth/magic")).toBe("/magic-link");
  });

  it("reads the token from the fragment (ACA-2952), the app scheme's fallback button too", () => {
    expect(magicLinkPathOf("https://academorix.com/auth/magic#token=t-2")).toBe(
      "/magic-link?token=t-2",
    );
    expect(magicLinkPathOf("/ar/auth/magic#token=x")).toBe("/magic-link?token=x");
    expect(magicLinkPathOf("academorix://magic-link#token=y")).toBe("/magic-link?token=y");
  });

  it("leaves every other path alone", () => {
    expect(magicLinkPathOf("/s/abc")).toBeNull();
    expect(magicLinkPathOf("/auth/magical?token=x")).toBeNull();
    expect(magicLinkPathOf("academorix://magic-link?token=x")).toBeNull();
  });
});
