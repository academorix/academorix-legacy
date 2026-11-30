import { generateKeyPairSync, verify } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  APPLE_CLIENT_SECRET_TTL_S,
  mintAppleClientSecret,
} from "../functions/apple-client-secret.function";

describe("apple client secret", () => {
  const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
  const pem = privateKey.export({ type: "pkcs8", format: "pem" }).toString();
  const jwt = mintAppleClientSecret(
    { teamId: "TEAM123", keyId: "KEY456", privateKey: pem },
    "app.example.signin",
    1_000,
  );
  const [h = "", p = "", s = ""] = jwt.split(".");
  const json = (part: string): unknown => JSON.parse(Buffer.from(part, "base64url").toString());

  it("carries Apple's required header and claims", () => {
    expect(json(h)).toEqual({ alg: "ES256", kid: "KEY456", typ: "JWT" });
    expect(json(p)).toEqual({
      iss: "TEAM123",
      iat: 1_000,
      exp: 1_000 + APPLE_CLIENT_SECRET_TTL_S,
      aud: "https://appleid.apple.com",
      sub: "app.example.signin",
    });
  });

  it("stays inside Apple's 6-month cap", () => {
    expect(APPLE_CLIENT_SECRET_TTL_S).toBeLessThan(15_777_000);
  });

  it("is a valid ES256 (raw r||s) signature", () => {
    const sig = Buffer.from(s, "base64url");
    expect(sig.length).toBe(64);
    expect(
      verify(
        "sha256",
        Buffer.from(`${h}.${p}`),
        { key: publicKey, dsaEncoding: "ieee-p1363" },
        sig,
      ),
    ).toBe(true);
  });
});
