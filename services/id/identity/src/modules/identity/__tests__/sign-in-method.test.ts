import type { SignInMethod } from "@academorix/domain";
import { describe, expect, it } from "vitest";

import { signInMethodFor } from "../../sign_in/functions/sign-in-method.function";

/** UAE PASS's generic OAuth provider id (uae-pass.ts; held equal there by uae-pass.test.ts). */
const UAE_PASS_PROVIDER_ID = "uaepass";

/*
 * The session's sign-in method from Better Auth's endpoint (sign-in-method.ts). Better Auth 1.7.25
 * passes the route TEMPLATE as `ctx.path` and the provider in `ctx.params`, so every OAuth answer
 * is `/callback/:id` and is told apart by its provider id (auth realm r5 compared concrete paths
 * and recorded nothing for Google, Apple or UAE PASS).
 */

describe("an OAuth callback is mapped by its template and provider id", () => {
  it("records a Google session as google", () => {
    expect(signInMethodFor({ path: "/callback/:id", params: { id: "google" } })).toBe("google");
  });

  it("records an Apple session as apple", () => {
    expect(signInMethodFor({ path: "/callback/:id", params: { id: "apple" } })).toBe("apple");
  });

  it("records a UAE PASS session as uae_pass, under the plugin's own provider id", () => {
    expect(signInMethodFor({ path: "/callback/:id", params: { id: UAE_PASS_PROVIDER_ID } })).toBe(
      "uae_pass",
    );
    expect(
      signInMethodFor({
        path: "/oauth2/callback/:providerId",
        params: { providerId: UAE_PASS_PROVIDER_ID },
      }),
    ).toBe("uae_pass");
  });

  it("reads the provider from the template's own parameter only", () => {
    expect(signInMethodFor({ path: "/callback/:id", params: { providerId: "google" } })).toBeNull();
    expect(
      signInMethodFor({ path: "/oauth2/callback/:providerId", params: { id: "google" } }),
    ).toBeNull();
  });

  it("records nothing for an unknown provider, a missing one or params of the wrong shape", () => {
    expect(signInMethodFor({ path: "/callback/:id", params: { id: "github" } })).toBeNull();
    expect(signInMethodFor({ path: "/callback/:id" })).toBeNull();
    expect(signInMethodFor({ path: "/callback/:id", params: "google" })).toBeNull();
    expect(signInMethodFor({ path: "/callback/:id", params: { id: 7 } })).toBeNull();
    expect(signInMethodFor({ path: "/callback/:id", params: null })).toBeNull();
  });
});

/** Endpoints whose template is the whole answer, and the method each records. */
const FIXED: [string, SignInMethod][] = [
  ["/sign-in/email", "password"],
  ["/two-factor/verify-totp", "password"],
  ["/two-factor/verify-backup-code", "password"],
  ["/magic-link/verify", "email_link"],
  ["/email-otp/verify-email", "email_code"],
  ["/sign-in/email-otp", "email_code"],
  ["/passkey/verify-authentication", "passkey"],
  ["/sso/redeem", "sso"],
];

describe("the endpoints whose template is the whole answer", () => {
  it.each(FIXED)("%s is %s", (path, method) => {
    expect(signInMethodFor({ path })).toBe(method);
    // A parameter never changes a fixed endpoint's answer.
    expect(signInMethodFor({ path, params: { id: "google" } })).toBe(method);
  });

  it("records nothing for a path it does not know, or no path at all", () => {
    expect(signInMethodFor({ path: "/sign-in/phone-number" })).toBeNull();
    expect(signInMethodFor({ path: "/verify-email" })).toBeNull();
    expect(signInMethodFor({ path: null })).toBeNull();
    expect(signInMethodFor({})).toBeNull();
    expect(signInMethodFor(null)).toBeNull();
    expect(signInMethodFor(undefined)).toBeNull();
  });
});

/*
 * A sign-in with the provider's ID token makes its session at `/sign-in/social` (auth realm r2,
 * verifier item 5): the console's Google One Tap (`google_token`) and the phone app's native Apple
 * and Google sheets (apps/academorix/mobile/src/functions/social-sign-in.function.ts) send `{ provider, idToken: { token } }`.
 */
describe("an ID-token sign-in at /sign-in/social is mapped by its provider", () => {
  const social = (body: unknown) => signInMethodFor({ path: "/sign-in/social", body });

  it("records Google One Tap and the phone's native Google sheet as google", () => {
    expect(social({ provider: "google", idToken: { token: "eyJ.google" } })).toBe("google");
  });

  it("records the phone's native Apple sheet as apple, its nonce beside the token", () => {
    expect(social({ provider: "apple", idToken: { token: "eyJ.apple", nonce: "n-1" } })).toBe(
      "apple",
    );
  });

  it("records nothing without an ID token: that call only answers a redirect", () => {
    expect(social({ provider: "google" })).toBeNull();
    expect(social({ provider: "google", idToken: { token: "" } })).toBeNull();
    expect(social({ provider: "google", idToken: "eyJ.google" })).toBeNull();
    expect(signInMethodFor({ path: "/sign-in/social" })).toBeNull();
  });

  it("records nothing for an unknown provider or a body of the wrong shape", () => {
    expect(social({ provider: "github", idToken: { token: "t" } })).toBeNull();
    expect(social({ provider: 7, idToken: { token: "t" } })).toBeNull();
    expect(social("google")).toBeNull();
    expect(social(null)).toBeNull();
  });

  it("reads the provider from the body on that path only", () => {
    expect(
      signInMethodFor({
        path: "/sign-in/email",
        body: { provider: "google", idToken: { token: "t" } },
      }),
    ).toBe("password");
    expect(
      signInMethodFor({
        path: "/callback/:id",
        body: { provider: "google", idToken: { token: "t" } },
      }),
    ).toBeNull();
  });
});
