import { createHash, randomBytes } from "node:crypto";

import { fromPublicId } from "@academorix/db";
import { APIError } from "encore.dev/api";
import { afterEach, describe, expect, it } from "vitest";
import { config, identity } from "~encore/clients";

import type { AuthData } from "../../../../../../platform/service-kit/auth-data";
import { envConfig } from "../../../../../../platform/service-kit/env-config";
import { testSlug } from "../../../../../../platform/service-kit/testing";
import { resolveAuth } from "../services/auth.service";
import { getAuth } from "../services/better-auth.service";
import { db } from "../../../database/database";
import {
  authorizeDesktopFrom,
  desktopHash,
  desktopSignInGate,
  exchangeDesktopCode,
  readDesktopSignInFlag,
  resetDesktopSignInFlagCache,
} from "../actions/desktop-sign-in.action";
import {
  ALL_DESKTOP_CALLBACKS,
  DESKTOP_SIGN_IN_FLAG,
  desktopCallbackFor,
  type DesktopSignInReading,
  SIGN_IN_WITH_BROWSER_CODE,
} from "../actions/desktop-sign-in-rule";

/*
 * ACA-2854, the server half of desktop sign-in for the Electron app (desktop-sign-in.test.ts
 * proves the flow itself: who may mint, the session the app gets, single use, the wrong verifier
 * and state, expiry, the academy, sign-out). Here: PKCE is S256 only, the callback address is
 * this environment's and an app of another environment is refused, the typed routes take a JSON
 * body only (after the switch), the platform flag
 * `identity.desktopBrowserSignIn` is a kill switch the server enforces, and a desktop window that
 * posts to `/auth/*` itself is told to use the browser, through the real `auth.handler`, for every
 * content type and method, never "wrong password". Every credential is made per run.
 */

const password = randomBytes(18).toString("base64url");
const APP_UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AcademorixDesktop/2.0.0";
const CHROME =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36";

const realGate = desktopSignInGate.read;
/** The switch turned off, and a flag store that could not be read. */
const OFF_READINGS: readonly DesktopSignInReading[] = [false, "unknown"];
afterEach(() => {
  desktopSignInGate.read = realGate;
  resetDesktopSignInFlagCache();
});

const pkce = () => {
  const verifier = randomBytes(32).toString("base64url");
  return {
    verifier,
    challenge: createHash("sha256").update(verifier).digest("base64url"),
    state: randomBytes(16).toString("base64url"),
  };
};

/** The API error's code ("ok" when it resolved). */
const codeOf = async (p: Promise<unknown>): Promise<string> => {
  try {
    await p;
    return "ok";
  } catch (e) {
    return e instanceof APIError ? e.code : String(e);
  }
};

/** This environment's callback, and every other environment's. */
const own = () => desktopCallbackFor(envConfig().name);
const others = () => ALL_DESKTOP_CALLBACKS.filter((c) => c !== own());

async function person(tag: string) {
  const email = `${testSlug(tag)}@example.test`;
  const user = await identity.createUser({
    email,
    name: "Elif Electron",
    password,
    givenName: "Elif",
    familyName: "Electron",
  });
  const token = (
    await getAuth().api.signInEmail({
      body: { email, password },
      headers: new Headers({ "user-agent": CHROME }),
    })
  ).token;
  return { token, email, userId: user.userId, uuid: fromPublicId("user", user.userId) };
}

/** The session's own cookie (`name=signed value`), as the browser holds it. */
async function cookieOf(token: string): Promise<string> {
  const r = await getAuth().api.updateUser({
    headers: new Headers({ authorization: `Bearer ${token}` }),
    body: { name: "Elif Electron" },
    returnHeaders: true,
  });
  for (const c of r.headers.getSetCookie()) {
    const pair = (c.split(";")[0] ?? "").trim();
    if (pair.slice(0, pair.indexOf("=")).endsWith("session_token")) return pair;
  }
  throw new Error("the session cookie was not set");
}

/** The browser's session through the real authHandler. */
async function browser(token: string): Promise<AuthData> {
  const a = await resolveAuth({ cookie: await cookieOf(token) });
  expect(a.method).toBe("session_cookie");
  return a;
}

async function mint(
  token: string,
  extra: { codeChallengeMethod?: string; redirectUri?: string } = {},
  p = pkce(),
) {
  const r = await identity.authorizeDesktop(
    { state: p.state, codeChallenge: p.challenge, ...extra },
    { authData: await browser(token) },
  );
  return { ...p, ...r };
}

const boundTo = async (code: string) =>
  (
    await db.queryRow<{ redirect_uri: string | null }>`
      SELECT redirect_uri FROM desktop_sign_in_codes WHERE code_hash = ${desktopHash(code)}`
  )?.redirect_uri;

describe("PKCE is S256 only", () => {
  it("the method, when sent, must be S256; plain and every other spelling are refused", async () => {
    const { token } = await person("pk1");
    const a = await browser(token);
    for (const method of ["plain", "s256", "SHA256", ""]) {
      const p = pkce();
      expect(
        await codeOf(
          identity.authorizeDesktop(
            { state: p.state, codeChallenge: p.challenge, codeChallengeMethod: method },
            { authData: a },
          ),
        ),
        method,
      ).toBe("invalid_argument");
    }
    // Nothing was minted for any of them.
    const none = await db.queryRow<{ n: number }>`
      SELECT count(*)::int AS n FROM desktop_sign_in_codes c
      JOIN "session" s ON s.id = c.session_id WHERE s.token = ${token}`;
    expect(none?.n).toBe(0);
    const ok = await mint(token, { codeChallengeMethod: "S256" });
    expect(ok.code).toMatch(/^[A-Za-z0-9_-]{43}$/);
  });

  it("a plain challenge (the verifier itself) can never be exchanged, and the code is burnt", async () => {
    const { token } = await person("pk2");
    const verifier = randomBytes(32).toString("base64url");
    const state = randomBytes(16).toString("base64url");
    const m = await mint(token, {}, { verifier, challenge: verifier, state });
    expect(
      await codeOf(exchangeDesktopCode({ code: m.code, codeVerifier: verifier, state }, APP_UA)),
    ).toBe("permission_denied");
    expect(await boundTo(m.code)).toBe(own());
    const used = await db.queryRow<{ used: boolean }>`
      SELECT used_at IS NOT NULL AS used FROM desktop_sign_in_codes
      WHERE code_hash = ${desktopHash(m.code)}`;
    expect(used?.used).toBe(true);
  });

  it("a verifier that does not match the challenge is refused (PKCE mismatch)", async () => {
    const { token } = await person("pk3");
    const m = await mint(token, { codeChallengeMethod: "S256", redirectUri: own() });
    expect(
      await codeOf(
        exchangeDesktopCode(
          { code: m.code, codeVerifier: pkce().verifier, state: m.state, redirectUri: own() },
          APP_UA,
        ),
      ),
    ).toBe("permission_denied");
    // Burnt: the right verifier afterwards is refused too.
    expect(
      await codeOf(
        exchangeDesktopCode(
          { code: m.code, codeVerifier: m.verifier, state: m.state, redirectUri: own() },
          APP_UA,
        ),
      ),
    ).toBe("permission_denied");
  });
});

describe("the callback is this environment's app, and only it", () => {
  it("the mint binds every code to this environment's callback and names it", async () => {
    const { token } = await person("cb1");
    const plain = await mint(token);
    expect(plain.redirectUri).toBe(own());
    expect(await boundTo(plain.code)).toBe(own());
    const named = await mint(token, { redirectUri: own() });
    expect(named.redirectUri).toBe(own());
    expect(await boundTo(named.code)).toBe(own());
  });

  it("a mint that names another environment's callback, or any other address, is refused", async () => {
    const { token } = await person("cb2");
    const a = await browser(token);
    for (const redirectUri of [
      ...others(),
      `${own()}/`,
      `${own()}?code=x`,
      own().toUpperCase(),
      "https://evil.example/auth/callback",
      "evil://auth/callback",
    ]) {
      const p = pkce();
      expect(
        await codeOf(
          identity.authorizeDesktop(
            { state: p.state, codeChallenge: p.challenge, redirectUri },
            { authData: a },
          ),
        ),
        redirectUri,
      ).toBe("invalid_argument");
    }
  });

  it("the app of another environment is refused at the exchange, and the code is burnt", async () => {
    const { token } = await person("cb3");
    for (const wrong of others()) {
      const m = await mint(token, { codeChallengeMethod: "S256" });
      expect(
        await codeOf(
          exchangeDesktopCode(
            { code: m.code, codeVerifier: m.verifier, state: m.state, redirectUri: wrong },
            APP_UA,
          ),
        ),
        wrong,
      ).toBe("permission_denied");
      // Burnt by the first attempt: the right app afterwards gets nothing.
      expect(
        await codeOf(
          exchangeDesktopCode(
            { code: m.code, codeVerifier: m.verifier, state: m.state, redirectUri: own() },
            APP_UA,
          ),
        ),
      ).toBe("permission_denied");
    }
  });

  it("a code bound to another environment's callback is refused to this one's app", async () => {
    const { token } = await person("cb4");
    const m = await mint(token);
    // As if the row came from another environment's mint.
    const other = others()[0] ?? "";
    await db.exec`
      UPDATE desktop_sign_in_codes SET redirect_uri = ${other}
      WHERE code_hash = ${desktopHash(m.code)}`;
    expect(
      await codeOf(
        exchangeDesktopCode(
          { code: m.code, codeVerifier: m.verifier, state: m.state, redirectUri: own() },
          APP_UA,
        ),
      ),
    ).toBe("permission_denied");
  });

  it("this environment's app gets its session; the installed Tauri app, naming none, still does", async () => {
    const { token, userId } = await person("cb5");
    const electron = await mint(token, { codeChallengeMethod: "S256" });
    const out = await exchangeDesktopCode(
      {
        code: electron.code,
        codeVerifier: electron.verifier,
        state: electron.state,
        redirectUri: electron.redirectUri,
      },
      APP_UA,
    );
    expect((await resolveAuth({ authorization: `Bearer ${out.token}` })).userID).toBe(userId);
    const tauri = await mint(token);
    const legacy = await exchangeDesktopCode(
      { code: tauri.code, codeVerifier: tauri.verifier, state: tauri.state },
      APP_UA,
    );
    expect((await resolveAuth({ authorization: `Bearer ${legacy.token}` })).userID).toBe(userId);
  });

  it("a code is used once: a replay with every value right is refused", async () => {
    const { token } = await person("cb6");
    const m = await mint(token, { codeChallengeMethod: "S256" });
    const req = { code: m.code, codeVerifier: m.verifier, state: m.state, redirectUri: own() };
    expect(await codeOf(exchangeDesktopCode(req, APP_UA))).toBe("ok");
    expect(await codeOf(exchangeDesktopCode(req, APP_UA))).toBe("permission_denied");
  });
});

describe("the platform flag identity.desktopBrowserSignIn is a kill switch the server enforces", () => {
  it("is on in this environment (development defaults), read from the store", async () => {
    resetDesktopSignInFlagCache();
    expect(await config.platformCapabilityFlag({ key: DESKTOP_SIGN_IN_FLAG })).toEqual({
      on: true,
      source: "store",
    });
    expect(await readDesktopSignInFlag()).toBe(true);
  });

  it("off, or unreadable: the mint and the exchange answer not_found, as if they did not exist", async () => {
    const { token } = await person("ks1");
    const a = await browser(token);
    // A code minted while the switch was on.
    const m = await mint(token, { codeChallengeMethod: "S256" });
    for (const reading of OFF_READINGS) {
      desktopSignInGate.read = async () => reading;
      const p = pkce();
      expect(
        await codeOf(
          identity.authorizeDesktop(
            { state: p.state, codeChallenge: p.challenge },
            { authData: a },
          ),
        ),
        String(reading),
      ).toBe("not_found");
      expect(
        await codeOf(
          identity.exchangeDesktop({
            code: m.code,
            codeVerifier: m.verifier,
            state: m.state,
            redirectUri: own(),
          }),
        ),
        String(reading),
      ).toBe("not_found");
    }
    // The switch off spent nothing: back on, the code minted before still works once.
    desktopSignInGate.read = realGate;
    resetDesktopSignInFlagCache();
    expect(
      await codeOf(
        exchangeDesktopCode(
          { code: m.code, codeVerifier: m.verifier, state: m.state, redirectUri: own() },
          APP_UA,
        ),
      ),
    ).toBe("ok");
  });

  it("the refusal is the same answer either way, and names nothing", async () => {
    const { token } = await person("ks2");
    const a = await browser(token);
    const messages: string[] = [];
    for (const reading of OFF_READINGS) {
      desktopSignInGate.read = async () => reading;
      const p = pkce();
      try {
        await identity.authorizeDesktop(
          { state: p.state, codeChallenge: p.challenge },
          { authData: a },
        );
      } catch (e) {
        messages.push(e instanceof APIError ? `${e.code}:${e.message}` : String(e));
      }
    }
    expect(messages).toEqual(["not_found:not found", "not_found:not found"]);
  });

  it("signing out of the app never waits for the switch", async () => {
    const { token } = await person("ks3");
    const m = await mint(token, { codeChallengeMethod: "S256" });
    const out = await exchangeDesktopCode(
      { code: m.code, codeVerifier: m.verifier, state: m.state, redirectUri: own() },
      APP_UA,
    );
    desktopSignInGate.read = async () => false;
    const app = await resolveAuth({ authorization: `Bearer ${out.token}` });
    await identity.signOutDesktop({ authData: app });
    await expect(resolveAuth({ authorization: `Bearer ${out.token}` })).rejects.toBeTruthy();
  });
});

/** Every body type but JSON a browser or a program could name on the typed routes. */
const NOT_JSON = [
  "application/x-www-form-urlencoded",
  "multipart/form-data; boundary=academorix",
  "text/plain;charset=UTF-8",
  "",
];

const codesOf = async (token: string) =>
  (
    await db.queryRow<{ n: number }>`
      SELECT count(*)::int AS n FROM desktop_sign_in_codes c
      JOIN "session" s ON s.id = c.session_id WHERE s.token = ${token}`
  )?.n ?? 0;

const spent = async (code: string) =>
  (
    await db.queryRow<{ used: boolean }>`
      SELECT used_at IS NOT NULL AS used FROM desktop_sign_in_codes
      WHERE code_hash = ${desktopHash(code)}`
  )?.used;

describe("the typed routes take a JSON body only, after the switch (auth-read rule)", () => {
  const consoleOrigin = () => new URL(envConfig().consoleUrl).origin;

  it("a mint that names any other body type is refused like a malformed one and mints nothing", async () => {
    const { token } = await person("bt1");
    const a = await browser(token);
    for (const type of NOT_JSON) {
      const p = pkce();
      expect(
        await codeOf(
          authorizeDesktopFrom(
            a,
            { state: p.state, codeChallenge: p.challenge, codeChallengeMethod: "S256" },
            consoleOrigin(),
            type,
          ),
        ),
        type,
      ).toBe("invalid_argument");
    }
    expect(await codesOf(token)).toBe(0);
    const p = pkce();
    const ok = await authorizeDesktopFrom(
      a,
      { state: p.state, codeChallenge: p.challenge, codeChallengeMethod: "S256" },
      consoleOrigin(),
      "application/json; charset=utf-8",
    );
    expect(ok.redirectUri).toBe(own());
    expect(await codesOf(token)).toBe(1);
  });

  it("an exchange that names any other body type gets the one refusal and spends nothing", async () => {
    const { token } = await person("bt2");
    const m = await mint(token, { codeChallengeMethod: "S256" });
    const req = { code: m.code, codeVerifier: m.verifier, state: m.state, redirectUri: own() };
    for (const type of NOT_JSON)
      expect(await codeOf(exchangeDesktopCode(req, APP_UA, type)), type).toBe("permission_denied");
    expect(await spent(m.code)).toBe(false);
    expect(await codeOf(exchangeDesktopCode(req, APP_UA, "application/json"))).toBe("ok");
    expect(await spent(m.code)).toBe(true);
  });

  it("switched off or unreadable, a request of any body type still answers not_found", async () => {
    const { token } = await person("bt3");
    const a = await browser(token);
    const m = await mint(token, { codeChallengeMethod: "S256" });
    const req = { code: m.code, codeVerifier: m.verifier, state: m.state, redirectUri: own() };
    for (const reading of OFF_READINGS) {
      desktopSignInGate.read = async () => reading;
      for (const type of [...NOT_JSON, "application/json"]) {
        const p = pkce();
        expect(
          await codeOf(
            authorizeDesktopFrom(
              a,
              { state: p.state, codeChallenge: p.challenge },
              consoleOrigin(),
              type,
            ),
          ),
          `${String(reading)} ${type}`,
        ).toBe("not_found");
        expect(
          await codeOf(exchangeDesktopCode(req, APP_UA, type)),
          `${String(reading)} ${type}`,
        ).toBe("not_found");
      }
    }
    expect(await spent(m.code)).toBe(false);
  });
});

/** Better Auth's own handler, as the raw `/auth/*` endpoint calls it. */
const authBase = () => `${envConfig().apiBaseUrl.replace(/\/$/, "")}/auth`;

/** The `code` of a JSON answer, or undefined. */
async function answerCode(res: Response): Promise<unknown> {
  const body: unknown = await res
    .clone()
    .json()
    .catch(() => null);
  return typeof body === "object" && body !== null && "code" in body ? body.code : undefined;
}

/** One body per content type Better Auth parses (and one it does not). */
function bodies(
  fields: Record<string, string>,
): { type: string | null; body: string | FormData | null }[] {
  const form = new FormData();
  for (const [k, v] of Object.entries(fields)) form.set(k, v);
  return [
    { type: "application/json", body: JSON.stringify(fields) },
    { type: "application/x-www-form-urlencoded", body: new URLSearchParams(fields).toString() },
    { type: null, body: form },
    { type: "text/plain", body: JSON.stringify(fields) },
    { type: null, body: null },
  ];
}

const sessionsOf = async (uuid: string) =>
  (
    await db.queryRow<{ n: number }>`
      SELECT count(*)::int AS n FROM "session" WHERE "userId" = ${uuid}`
  )?.n ?? 0;

describe("a desktop window posting to /auth/* is told to use the browser, never 'wrong password'", () => {
  const WINDOWS = ["app://console", "tauri://localhost", "http://tauri.localhost"];
  const ROUTES = [
    "/sign-in/email",
    "/sign-up/email",
    "/sign-in/magic-link",
    "/email-otp/send-verification-otp",
    "/no-such-route",
  ];

  it("the right password from the app's window: refused with the real cause, for every content type", async () => {
    const p = await person("aw1");
    const before = await sessionsOf(p.uuid);
    for (const origin of WINDOWS)
      for (const { type, body } of bodies({ email: p.email, password })) {
        const res = await getAuth().handler(
          new Request(`${authBase()}/sign-in/email`, {
            method: "POST",
            headers: {
              origin,
              "sec-fetch-site": "cross-site",
              "sec-fetch-mode": "cors",
              ...(type ? { "content-type": type } : {}),
            },
            ...(body === null ? {} : { body }),
          }),
        );
        const label = `${origin} ${type ?? (body === null ? "no body" : "multipart")}`;
        expect(res.status, label).toBe(403);
        expect(await answerCode(res), label).toBe(SIGN_IN_WITH_BROWSER_CODE);
        expect(await answerCode(res), label).not.toBe("INVALID_EMAIL_OR_PASSWORD");
        expect(res.headers.getSetCookie(), label).toEqual([]);
      }
    // No session was made by any of them.
    expect(await sessionsOf(p.uuid)).toBe(before);
  });

  it("every route and every unsafe method gets the same answer; nothing reaches Better Auth", async () => {
    const p = await person("aw2");
    for (const route of ROUTES)
      for (const method of ["POST", "PUT", "PATCH", "DELETE"]) {
        const res = await getAuth().handler(
          new Request(`${authBase()}${route}`, {
            method,
            headers: { origin: "app://console", "content-type": "application/json" },
            body: JSON.stringify({ email: p.email, password: "not-the-password" }),
          }),
        );
        expect(res.status, `${method} ${route}`).toBe(403);
        expect(await answerCode(res), `${method} ${route}`).toBe(SIGN_IN_WITH_BROWSER_CODE);
      }
  });

  it("a wrong password from the app's window is not reported as a wrong password either", async () => {
    const p = await person("aw3");
    const res = await getAuth().handler(
      new Request(`${authBase()}/sign-in/email`, {
        method: "POST",
        headers: { origin: "app://console", "content-type": "application/json" },
        body: JSON.stringify({ email: p.email, password: "wrong-password-here" }),
      }),
    );
    expect(res.status).toBe(403);
    expect(await answerCode(res)).toBe(SIGN_IN_WITH_BROWSER_CODE);
  });

  it("safe methods from the window pass on to Better Auth as before", async () => {
    const res = await getAuth().handler(
      new Request(`${authBase()}/get-session`, { headers: { origin: "app://console" } }),
    );
    expect(res.status).not.toBe(403);
    expect(await answerCode(res)).not.toBe(SIGN_IN_WITH_BROWSER_CODE);
  });

  it("a browser on the console still signs in, and a wrong password there still reads as one", async () => {
    const p = await person("aw4");
    const origin = new URL(envConfig().consoleUrl).origin;
    const post = (pw: string) =>
      getAuth().handler(
        new Request(`${authBase()}/sign-in/email`, {
          method: "POST",
          headers: { origin, "content-type": "application/json", "user-agent": CHROME },
          body: JSON.stringify({ email: p.email, password: pw }),
        }),
      );
    const bad = await post("wrong-password-here");
    expect(bad.status).toBe(401);
    expect(await answerCode(bad)).toBe("INVALID_EMAIL_OR_PASSWORD");
    const good = await post(password);
    expect(good.status).toBe(200);
  });

  it("an app signed in with a bearer still does its account actions from its window", async () => {
    // The installed Tauri console (tauri://localhost, and http://tauri.localhost on Windows) and
    // the Electron app (app://console) send `Authorization: Bearer` and no cookie. Better Auth
    // never checked these requests' origin, so the guard must not refuse them either.
    for (const [i, origin] of WINDOWS.entries()) {
      const p = await person(`aw6${i}`);
      // A second session (another device) for "sign out everywhere else" to end.
      await getAuth().api.signInEmail({
        body: { email: p.email, password },
        headers: new Headers({ "user-agent": CHROME }),
      });
      expect(await sessionsOf(p.uuid), origin).toBeGreaterThanOrEqual(2);
      const post = (route: string, body: Record<string, string>) =>
        getAuth().handler(
          new Request(`${authBase()}${route}`, {
            method: "POST",
            headers: {
              origin,
              authorization: `Bearer ${p.token}`,
              "content-type": "application/json",
            },
            body: JSON.stringify(body),
          }),
        );

      const revoke = await post("/revoke-other-sessions", {});
      expect(await answerCode(revoke), origin).not.toBe(SIGN_IN_WITH_BROWSER_CODE);
      expect(revoke.status, origin).toBe(200);
      expect(await sessionsOf(p.uuid), origin).toBe(1);

      // A first factor needs a fresh confirm (ACA-2769 D1): the member confirmed with the code
      // emailed to them (what `POST /identity/me/step-up` stamps).
      await db.exec`UPDATE session SET "secondFactor" = 'email_code', "secondFactorAt" = now()
        WHERE token = ${p.token}`;
      const enable = await post("/two-factor/enable", { password });
      expect(await answerCode(enable), origin).not.toBe(SIGN_IN_WITH_BROWSER_CODE);
      expect(enable.status, origin).toBe(200);
    }
  });

  it("a sign-in with no credential is still refused; a bearer with a cookie is no credential", async () => {
    const p = await person("aw7");
    const before = await sessionsOf(p.uuid);
    const cookie = await cookieOf(p.token);
    const extras: Record<string, string>[] = [
      {},
      { cookie },
      { cookie, authorization: `Bearer ${p.token}` },
    ];
    for (const origin of WINDOWS)
      for (const extra of extras) {
        const res = await getAuth().handler(
          new Request(`${authBase()}/sign-in/email`, {
            method: "POST",
            headers: { origin, "content-type": "application/json", ...extra },
            body: JSON.stringify({ email: p.email, password }),
          }),
        );
        const label = `${origin} ${Object.keys(extra).join("+") || "none"}`;
        expect(res.status, label).toBe(403);
        expect(await answerCode(res), label).toBe(SIGN_IN_WITH_BROWSER_CODE);
      }
    expect(await sessionsOf(p.uuid)).toBe(before);
  });

  it("a bearer on a sign-in route from the window is still refused by Better Auth's own check", async () => {
    // The guard leaves a bearer request to Better Auth; its sign-in routes check the Origin
    // whatever the credential (`formCsrfMiddleware`), so the window still cannot sign in in place,
    // and the answer is never a wrong password.
    const p = await person("aw8");
    const before = await sessionsOf(p.uuid);
    for (const origin of WINDOWS) {
      const res = await getAuth().handler(
        new Request(`${authBase()}/sign-in/email`, {
          method: "POST",
          headers: {
            origin,
            authorization: `Bearer ${p.token}`,
            "content-type": "application/json",
          },
          body: JSON.stringify({ email: p.email, password }),
        }),
      );
      expect(res.status, origin).toBe(403);
      expect(await answerCode(res), origin).not.toBe("INVALID_EMAIL_OR_PASSWORD");
      expect(res.headers.getSetCookie(), origin).toEqual([]);
    }
    expect(await sessionsOf(p.uuid)).toBe(before);
  });

  it("the phone app (no Origin) is untouched", async () => {
    const p = await person("aw5");
    const res = await getAuth().handler(
      new Request(`${authBase()}/sign-in/email`, {
        method: "POST",
        headers: { "content-type": "application/json", "user-agent": "Academorix/1.4.0" },
        body: JSON.stringify({ email: p.email, password }),
      }),
    );
    expect(res.status).toBe(200);
  });
});
