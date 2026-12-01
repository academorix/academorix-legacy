import { describe, expect, it } from "vitest";
import { identity } from "~encore/clients";

import { APP_MAGIC_LINK_CALLBACK, magicLinkURL } from "../services/better-auth.service";
import { sessionTokenFrom } from "../actions/passkey-sign-in.action";
import { nativeOriginOf } from "../../security/actions/security.action";

const client = (data: unknown) => Buffer.from(JSON.stringify(data)).toString("base64url");

describe("native passkey sign-in", () => {
  it("accepts only an assertion from an allowed native origin", () => {
    const allowed = ["https://academorix.com"];
    const get = client({ type: "webauthn.get", origin: "https://academorix.com" });
    expect(nativeOriginOf(get, allowed, "webauthn.get")).toBe("https://academorix.com");
    // A registration's clientData can't be replayed as a sign-in, nor the other way round.
    expect(nativeOriginOf(get, allowed)).toBeNull();
    expect(
      nativeOriginOf(
        client({ type: "webauthn.get", origin: "https://evil.test" }),
        allowed,
        "webauthn.get",
      ),
    ).toBeNull();
  });

  it("reads the session token from the bearer header, else from the session cookie", () => {
    expect(sessionTokenFrom(new Headers({ "set-auth-token": "tok.sig" }))).toBe("tok.sig");
    const h = new Headers();
    h.append("set-cookie", "better-auth.passkey_challenge=abc; Path=/");
    h.append("set-cookie", "__Secure-better-auth.session_token=t%2Bk.sig; Path=/; HttpOnly");
    expect(sessionTokenFrom(h)).toBe("t+k.sig");
    expect(sessionTokenFrom(new Headers())).toBeNull();
  });

  it("hands out request options and an opaque challenge without a session or an email", async () => {
    const r = await identity.nativePasskeySignInOptions();
    expect(typeof r.options.challenge).toBe("string");
    expect(r.options.allowCredentials ?? []).toEqual([]); // discoverable: nobody's ids leak
    expect(r.challenge).toMatch(/passkey/);
  });

  it("refuses an assertion for a credential nobody holds", async () => {
    const { challenge } = await identity.nativePasskeySignInOptions();
    await expect(
      identity.nativePasskeySignInVerify({
        challenge,
        response: {
          id: "unknown-cred",
          rawId: "unknown-cred",
          type: "public-key",
          response: {
            clientDataJSON: client({ type: "webauthn.get", origin: "https://localhost" }),
            authenticatorData: "",
            signature: "",
          },
        },
      }),
    ).rejects.toMatchObject({ code: "unauthenticated" });
  });

  it("refuses a malformed challenge before touching Better Auth", async () => {
    await expect(
      identity.nativePasskeySignInVerify({
        challenge: "not a cookie",
        response: {
          id: "x",
          rawId: "x",
          type: "public-key",
          response: { clientDataJSON: "", authenticatorData: "", signature: "" },
        },
      }),
    ).rejects.toMatchObject({ code: "invalid_argument" });
  });
});

describe("magic link for the app", () => {
  const site = "https://academorix.com";
  it("emails the app link when the app asked for it", () => {
    const url = `https://api.test/auth/magic-link/verify?token=T1&callbackURL=${encodeURIComponent(APP_MAGIC_LINK_CALLBACK)}`;
    expect(magicLinkURL({ url, token: "T1" }, site)).toBe(
      "https://academorix.com/auth/magic#token=T1",
    );
    // ACA-2952: `identity.appLinksInFragment` off (production until the app reads the fragment).
    expect(magicLinkURL({ url, token: "T1" }, site, false)).toBe(
      "https://academorix.com/auth/magic?token=T1",
    );
  });

  it("keeps Better Auth's link for every other caller", () => {
    const url =
      "https://api.test/auth/magic-link/verify?token=T2&callbackURL=https%3A%2F%2Fconsole.test%2F";
    expect(magicLinkURL({ url, token: "T2" }, site)).toBe(url);
    expect(magicLinkURL({ url: "not a url", token: "T3" }, site)).toBe("not a url");
  });
});
