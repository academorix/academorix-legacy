import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";

import { keyringFrom } from "@academorix/backend-kit/token-crypto";
import { genericOAuth } from "better-auth/plugins";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import {
  holdPendingIdentity,
  idnAad,
  idnHash,
  isVerifiedLevel,
  mapUaePassProfile,
  normalizeIdn,
  normalizeUserType,
  peekPendingIdentity,
  publicProfileOf,
  readUaePassProfile,
  takePendingIdentity,
  UAE_PASS_REFUSALS,
  UAE_PASS_SCOPE,
  UAE_PASS_WEB_ACR,
  uaePassGate,
  uaePassHost,
  uaePassLevel,
  uaePassOAuth,
  uaePassRedirectURI,
  verifiedNames,
  type UaePassIdentity,
} from "./uae-pass";

/*
 * Backlog 16.3: UAE PASS as a generic-OAuth provider, exercised against a fake UAE PASS IdP on
 * a local port — the real Better Auth provider object (authorize URL, back-channel token call
 * with HTTP Basic, userinfo, logout URL), the Emirates ID handling and the sign-in / link /
 * sign-up gate. No network beyond 127.0.0.1, no secret values.
 */

const CLIENT_ID = "sentinel-uaepass-client-7f3a-never-printed";
const CLIENT_SECRET = "sentinel-uaepass-secret-9c1e-never-printed";
const HASH_KEY = "sentinel-uaepass-idn-hash-4b2d-never-printed";
const AUTH_BASE = "https://api.example.test/auth";
const REDIRECT = `${AUTH_BASE}/callback/uaepass`;
const POST_LOGOUT = "https://console.example.test/sign-in";
const IDN = "784-1990-1234567-1";
const IDN_DIGITS = "784199012345671";

const crypto = {
  keyring: () => keyringFrom({ value: undefined, allowDevKey: true, name: "test" }),
  hashKey: () => HASH_KEY,
};

const sop3Profile = {
  sub: "uaepass-uuid-sop3",
  uuid: "uaepass-uuid-sop3",
  userType: "SOP3",
  fullnameEN: "Sara Ali",
  fullnameAR: "سارة علي",
  firstnameEN: "Sara",
  lastnameEN: "Ali",
  nationalityEN: "ARE",
  gender: "Female",
  email: "Sara@Example.test",
  mobile: "971500000000",
  idn: IDN,
};

/* ---------------------------------------------------------------- the fake UAE PASS IdP --- */

interface TokenCall {
  authorization: string | undefined;
  body: URLSearchParams;
}

let server: Server;
let host = "";
const tokenCalls: TokenCall[] = [];
let userInfoProfile: Record<string, unknown> = sop3Profile;

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve) => {
    let s = "";
    req.on("data", (c) => (s += c));
    req.on("end", () => resolve(s));
  });
}

function json(res: ServerResponse, status: number, body: unknown) {
  res.writeHead(status, { "content-type": "application/json" });
  res.end(JSON.stringify(body));
}

beforeAll(async () => {
  server = createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", "http://idp.local");
    if (req.method === "POST" && url.pathname === "/idshub/token") {
      const body = new URLSearchParams(await readBody(req));
      tokenCalls.push({ authorization: req.headers.authorization, body });
      const basic = `Basic ${Buffer.from(`${CLIENT_ID}:${CLIENT_SECRET}`).toString("base64")}`;
      if (
        req.headers.authorization !== basic ||
        body.get("grant_type") !== "authorization_code" ||
        body.get("code") !== "good-code" ||
        body.get("redirect_uri") !== REDIRECT
      )
        return json(res, 400, { error: "invalid_grant" });
      return json(res, 200, {
        access_token: "fake-access-token",
        token_type: "Bearer",
        expires_in: 3600,
        scope: UAE_PASS_SCOPE,
      });
    }
    if (req.method === "GET" && url.pathname === "/idshub/userinfo") {
      if (req.headers.authorization !== "Bearer fake-access-token")
        return json(res, 401, { error: "invalid_token" });
      return json(res, 200, userInfoProfile);
    }
    json(res, 404, {});
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  host = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(async () => {
  await new Promise<void>((r) => server.close(() => r()));
});

interface Provider {
  createAuthorizationURL(d: {
    state: string;
    codeVerifier: string;
    redirectURI: string;
  }): Promise<URL> | URL;
  validateAuthorizationCode(d: {
    code: string;
    redirectURI: string;
    codeVerifier?: string;
  }): Promise<{ accessToken?: string }>;
  getUserInfo(t: { accessToken?: string }): Promise<{
    user: { email?: string; name?: string; emailVerified?: boolean };
    data: Record<string, unknown>;
  } | null>;
  createEndSessionURL(d: { idToken?: string | null }): Promise<URL | null>;
  accountSubject(c: { tokens: unknown; profile: Record<string, unknown> }): unknown;
}

async function provider(): Promise<Provider> {
  const cfg = uaePassOAuth(
    { clientId: CLIENT_ID, clientSecret: CLIENT_SECRET },
    {
      production: false,
      authBaseURL: AUTH_BASE,
      postLogoutURL: POST_LOGOUT,
      crypto,
      hostOverride: host,
    },
  );
  if (!cfg) throw new Error("expected a config");
  const plugin = genericOAuth({ config: [cfg] });
  const silent = { error: () => {}, warn: () => {}, info: () => {}, debug: () => {} };
  const out = (await plugin.init!({
    logger: silent,
    socialProviders: [],
    baseURL: AUTH_BASE,
  } as never)) as { context: { socialProviders: Provider[] } };
  return out.context.socialProviders[0]!;
}

/* ------------------------------------------------------------------------------ tests --- */

describe("uae pass provider config", () => {
  it("is off without both credentials", () => {
    const o = { production: false, authBaseURL: AUTH_BASE, postLogoutURL: POST_LOGOUT, crypto };
    expect(uaePassOAuth({ clientId: "x" }, o)).toBeUndefined();
    expect(uaePassOAuth({ clientSecret: "x" }, o)).toBeUndefined();
  });

  it("uses the staging IdP everywhere but production", () => {
    const o = { authBaseURL: AUTH_BASE, postLogoutURL: POST_LOGOUT, crypto };
    const creds = { clientId: "a", clientSecret: "b" };
    expect(uaePassOAuth(creds, { ...o, production: false })?.tokenUrl).toBe(
      "https://stg-id.uaepass.ae/idshub/token",
    );
    const prod = uaePassOAuth(creds, { ...o, production: true });
    expect(prod?.authorizationUrl).toBe("https://id.uaepass.ae/idshub/authorize");
    expect(prod?.userInfoUrl).toBe("https://id.uaepass.ae/idshub/userinfo");
    expect(prod?.authentication).toBe("basic");
    expect(prod?.disableImplicitSignUp).toBe(true);
    expect(uaePassHost(true)).toBe("https://id.uaepass.ae");
  });

  it("registers one exact redirect URI per environment", () => {
    expect(uaePassRedirectURI(AUTH_BASE)).toBe(REDIRECT);
    expect(uaePassRedirectURI(`${AUTH_BASE}/`)).toBe(REDIRECT);
  });
});

describe("uae pass against a fake IdP", () => {
  it("builds the authorize URL with state, the exact redirect URI, scope and acr_values", async () => {
    const p = await provider();
    const url = new URL(
      (
        await p.createAuthorizationURL({
          state: "opaque-state",
          codeVerifier: "v".repeat(64),
          redirectURI: "https://somewhere-else.example.test/cb",
        })
      ).toString(),
    );
    expect(`${url.origin}${url.pathname}`).toBe(`${host}/idshub/authorize`);
    expect(url.searchParams.get("response_type")).toBe("code");
    expect(url.searchParams.get("client_id")).toBe(CLIENT_ID);
    expect(url.searchParams.get("redirect_uri")).toBe(REDIRECT);
    expect(url.searchParams.get("state")).toBe("opaque-state");
    expect(url.searchParams.get("scope")).toBe(UAE_PASS_SCOPE);
    expect(url.searchParams.get("acr_values")).toBe(UAE_PASS_WEB_ACR);
    expect(url.searchParams.has("code_challenge")).toBe(false);
    expect(url.toString()).not.toContain(CLIENT_SECRET);
  });

  it("exchanges the code over the back channel with HTTP Basic and the registered redirect URI", async () => {
    const p = await provider();
    tokenCalls.length = 0;
    const tokens = await p.validateAuthorizationCode({ code: "good-code", redirectURI: REDIRECT });
    expect(tokens.accessToken).toBe("fake-access-token");
    expect(tokenCalls).toHaveLength(1);
    const call = tokenCalls[0]!;
    expect(call.authorization?.startsWith("Basic ")).toBe(true);
    expect(call.body.get("client_secret")).toBeNull();
    expect(call.body.get("code_verifier")).toBeNull();
    expect(call.body.get("redirect_uri")).toBe(REDIRECT);
  });

  it("refuses a code the IdP rejects", async () => {
    const p = await provider();
    await expect(
      p.validateAuthorizationCode({ code: "stolen-code", redirectURI: REDIRECT }),
    ).rejects.toBeTruthy();
  });

  it("maps userinfo to a user and hands Better Auth no Emirates ID", async () => {
    userInfoProfile = sop3Profile;
    const p = await provider();
    const r = await p.getUserInfo({ accessToken: "fake-access-token" });
    expect(r?.user).toMatchObject({
      email: "sara@example.test",
      name: "Sara Ali",
      emailVerified: true,
    });
    expect(r?.data.uuid).toBe("uaepass-uuid-sop3");
    const leaked = JSON.stringify(r);
    expect(leaked).not.toContain(IDN_DIGITS);
    expect(leaked).not.toContain("1234567");
    expect(leaked).not.toContain("idn");
    expect(p.accountSubject({ tokens: {}, profile: r!.data })).toBe("uaepass-uuid-sop3");

    const held = peekPendingIdentity("uaepass-uuid-sop3");
    expect(held?.userType).toBe("SOP3");
    expect(held?.idn?.last4).toBe("5671");
    expect(held?.idn?.hash).toBe(idnHash(IDN_DIGITS, HASH_KEY));
    expect(held?.idn?.sealed).not.toContain(IDN_DIGITS);
    expect(
      crypto
        .keyring()
        .open({ keyId: held!.idn!.keyId, blob: held!.idn!.sealed }, idnAad("uaepass-uuid-sop3")),
    ).toBe(IDN_DIGITS);
    takePendingIdentity("uaepass-uuid-sop3");
  });

  it("answers null for a rejected access token", async () => {
    const p = await provider();
    expect(await p.getUserInfo({ accessToken: "expired" })).toBeNull();
  });

  it("logs out at /idshub/logout and returns to the console", async () => {
    const p = await provider();
    const url = await p.createEndSessionURL({ idToken: null });
    expect(url).not.toBeNull();
    expect(`${url!.origin}${url!.pathname}`).toBe(`${host}/idshub/logout`);
    expect(url!.searchParams.get("redirect_uri")).toBe(POST_LOGOUT);
  });
});

describe("uae pass profile", () => {
  it("normalises user types, failing closed to SOP1", () => {
    expect(normalizeUserType("sop2")).toBe("SOP2");
    expect(normalizeUserType("SOP3")).toBe("SOP3");
    expect(normalizeUserType("SOP9")).toBe("SOP1");
    expect(normalizeUserType(undefined)).toBe("SOP1");
  });

  it("accepts only a 15-digit 784 Emirates ID", () => {
    expect(normalizeIdn(IDN)).toBe(IDN_DIGITS);
    expect(normalizeIdn(IDN_DIGITS)).toBe(IDN_DIGITS);
    expect(normalizeIdn("123")).toBeNull();
    expect(normalizeIdn("999199012345671")).toBeNull();
  });

  it("drops an Emirates ID on an SOP1 profile and needs a subject", () => {
    const sop1 = readUaePassProfile({ ...sop3Profile, uuid: "u-1", userType: "SOP1" }, crypto);
    expect(sop1?.userType).toBe("SOP1");
    expect(sop1?.idn).toBeNull();
    expect(readUaePassProfile({ email: "a@b.test" }, crypto)).toBeNull();
  });

  it("the public profile and the user mapping carry no Emirates ID", () => {
    const i = readUaePassProfile(sop3Profile, crypto)!;
    const pub = publicProfileOf(i);
    expect(JSON.stringify(pub)).not.toContain(IDN_DIGITS);
    expect(mapUaePassProfile(pub)).toEqual({
      name: "Sara Ali",
      email: "sara@example.test",
      emailVerified: true,
    });
  });
});

describe("uae pass gate", () => {
  const identity = (subject: string, userType: "SOP1" | "SOP2" | "SOP3"): UaePassIdentity => ({
    subject,
    userType,
    attributes: readUaePassProfile({ ...sop3Profile, uuid: subject }, crypto)!.attributes,
    idn:
      userType === "SOP1"
        ? null
        : { keyId: "dev", sealed: "x", hash: `hash-${subject}`, last4: "5671" },
  });
  const none = { userWithIdnHash: async () => null };

  it("refuses when the profile wasn't read in this callback", async () => {
    expect(
      await uaePassGate(
        { action: "sign-in", userId: "u", profile: { uuid: "never-held" }, explicitLink: false },
        none,
      ),
    ).toBe(UAE_PASS_REFUSALS.profileUnavailable);
  });

  it("lets any user type sign in to an account already linked", async () => {
    holdPendingIdentity(identity("g-sop1", "SOP1"));
    expect(
      await uaePassGate(
        { action: "sign-in", userId: "u1", profile: { uuid: "g-sop1" }, explicitLink: false },
        none,
      ),
    ).toBeUndefined();
  });

  it("never links implicitly because an account has the same email", async () => {
    holdPendingIdentity(identity("g-implicit", "SOP3"));
    expect(
      await uaePassGate(
        {
          action: "link-account",
          userId: "u1",
          profile: { uuid: "g-implicit" },
          explicitLink: false,
        },
        none,
      ),
    ).toBe(UAE_PASS_REFUSALS.linkRequired);
  });

  it("links an SOP2 / SOP3 identity the signed-in user asked for", async () => {
    holdPendingIdentity(identity("g-link", "SOP2"));
    expect(
      await uaePassGate(
        { action: "link-account", userId: "u1", profile: { uuid: "g-link" }, explicitLink: true },
        none,
      ),
    ).toBeUndefined();
  });

  it("refuses to link or sign up an SOP1 identity", async () => {
    holdPendingIdentity(identity("g-sop1b", "SOP1"));
    for (const action of ["link-account", "create-user"] as const)
      expect(
        await uaePassGate(
          {
            action,
            userId: action === "create-user" ? null : "u1",
            profile: { uuid: "g-sop1b" },
            explicitLink: true,
          },
          none,
        ),
      ).toBe(UAE_PASS_REFUSALS.unverified);
  });

  it("one Emirates ID verifies one account", async () => {
    holdPendingIdentity(identity("g-dup", "SOP3"));
    const taken = { userWithIdnHash: async () => "other-user" };
    expect(
      await uaePassGate(
        { action: "create-user", userId: null, profile: { uuid: "g-dup" }, explicitLink: false },
        taken,
      ),
    ).toBe(UAE_PASS_REFUSALS.identityInUse);
    expect(
      await uaePassGate(
        { action: "link-account", userId: "u1", profile: { uuid: "g-dup" }, explicitLink: true },
        taken,
      ),
    ).toBe(UAE_PASS_REFUSALS.identityInUse);
    // Re-linking the account that already holds it is fine.
    expect(
      await uaePassGate(
        {
          action: "link-account",
          userId: "other-user",
          profile: { uuid: "g-dup" },
          explicitLink: true,
        },
        taken,
      ),
    ).toBeUndefined();
  });

  it("forgets a held profile after a minute", () => {
    const t0 = 1_000_000;
    holdPendingIdentity(identity("g-old", "SOP2"), t0);
    expect(peekPendingIdentity("g-old", t0 + 30_000)).not.toBeNull();
    expect(peekPendingIdentity("g-old", t0 + 61_000)).toBeNull();
    expect(takePendingIdentity("g-old", t0 + 61_000)).toBeNull();
  });
});

describe("uae pass verification level (16.6)", () => {
  it("only SOP2/3 count as verified; unknown is SOP1", () => {
    expect(uaePassLevel("SOP3")).toBe("sop3");
    expect(uaePassLevel("SOP2")).toBe("sop2");
    expect(uaePassLevel("SOP1")).toBe("sop1");
    expect(uaePassLevel(undefined)).toBe("sop1");
    expect(uaePassLevel("visitor")).toBe("sop1");
    expect(isVerifiedLevel("sop2")).toBe(true);
    expect(isVerifiedLevel("sop1")).toBe(false);
    expect(isVerifiedLevel(null)).toBe(false);
  });
  it("takes EN / AR names from full or split fields", () => {
    expect(
      verifiedNames({ firstnameEN: "Sara", lastnameEN: "Ali", fullnameAR: " سارة علي " }),
    ).toEqual({
      en: "Sara Ali",
      ar: "سارة علي",
    });
    expect(verifiedNames({})).toEqual({ en: null, ar: null });
  });
});
