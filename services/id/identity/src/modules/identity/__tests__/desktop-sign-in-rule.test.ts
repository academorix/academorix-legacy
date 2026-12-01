import { FLAG_CATALOGUE } from "@academorix/api";
import { describe, expect, it } from "vitest";

import {
  ALL_DESKTOP_CALLBACKS,
  carriesBearerSession,
  challengeMethodAllowed,
  DESKTOP_SIGN_IN_FLAG,
  desktopBodyTypeAllowed,
  desktopCallbackFor,
  desktopFlagReadingOf,
  desktopRedirectAllowed,
  desktopSchemeFor,
  desktopWindowRefusalBody,
  desktopWindowRefused,
  exchangeRedirectAllowed,
  isDesktopWindowOrigin,
  SIGN_IN_WITH_BROWSER_CODE,
} from "../actions/desktop-sign-in-rule";

/*
 * ACA-2854, the pure rules of desktop sign-in through the system browser: S256 only, JSON bodies
 * only on the typed routes, one callback address per environment, and the app-window refusal on `/auth/*` that never reads as a wrong
 * password. Runs without a database (`desktop-sign-in-electron.test.ts` runs the endpoints).
 */

/** What `authTrustedOrigins()` holds besides web origins: the phone app's scheme. */
const TRUSTED = ["https://console.academorix.com", "https://*.academorix.com", "academorix://"];

/** A request with neither an `Authorization` header nor a cookie (the in-window sign-in form). */
const NO_CREDENTIAL = { authorization: null, hasCookie: false };

describe("the callback address is fixed per environment", () => {
  it("production is academorix://, staging (and a local run, and a test) academorix-staging://", () => {
    expect(desktopSchemeFor("production")).toBe("academorix");
    expect(desktopSchemeFor("staging")).toBe("academorix-staging");
    expect(desktopSchemeFor("local")).toBe("academorix-staging");
    expect(desktopSchemeFor("test")).toBe("academorix-staging");
    expect(desktopCallbackFor("production")).toBe("academorix://auth/callback");
    expect(desktopCallbackFor("staging")).toBe("academorix-staging://auth/callback");
    expect(ALL_DESKTOP_CALLBACKS).toEqual([
      "academorix://auth/callback",
      "academorix-staging://auth/callback",
    ]);
  });

  it("another environment's scheme is refused, both ways", () => {
    expect(desktopRedirectAllowed("production", "academorix-staging://auth/callback")).toBe(false);
    expect(desktopRedirectAllowed("staging", "academorix://auth/callback")).toBe(false);
    expect(desktopRedirectAllowed("test", "academorix://auth/callback")).toBe(false);
    expect(desktopRedirectAllowed("production", "academorix://auth/callback")).toBe(true);
    expect(desktopRedirectAllowed("staging", "academorix-staging://auth/callback")).toBe(true);
  });

  it("no other spelling, path, query, fragment or scheme passes", () => {
    const env = "staging";
    for (const bad of [
      "ACADEMORIX-STAGING://auth/callback",
      "academorix-staging://auth/callback/",
      "academorix-staging://auth/callback?code=x",
      "academorix-staging://auth/callback#x",
      "academorix-staging://auth/other",
      "academorix-staging:/auth/callback",
      "academorix-staging:auth/callback",
      " academorix-staging://auth/callback",
      "https://console.academorix.com/desktop/callback",
      "javascript:alert(1)",
      "evil://auth/callback",
      "",
      null,
      42,
      ["academorix-staging://auth/callback"],
    ])
      expect(desktopRedirectAllowed(env, bad)).toBe(false);
    // The installed Tauri app names none: allowed, and the server uses its own address.
    expect(desktopRedirectAllowed(env, undefined)).toBe(true);
  });

  it("an app that names its callback at the exchange must name the bound one, of this environment", () => {
    const own = desktopCallbackFor("staging");
    expect(exchangeRedirectAllowed("staging", own, own)).toBe(true);
    // The production app (academorix://) exchanging a staging code: refused.
    expect(exchangeRedirectAllowed("staging", own, "academorix://auth/callback")).toBe(false);
    // A production code exchanged by the staging app: refused.
    const prod = desktopCallbackFor("production");
    expect(exchangeRedirectAllowed("production", prod, own)).toBe(false);
    // Bound to another address than the one named (a code from another environment's row).
    expect(exchangeRedirectAllowed("staging", prod, own)).toBe(false);
    for (const bad of ["", "academorix-staging://auth/callback/", null, 1])
      expect(exchangeRedirectAllowed("staging", own, bad)).toBe(false);
    // A code minted before ACA-2854 (unbound): this environment's address, or none.
    expect(exchangeRedirectAllowed("staging", null, own)).toBe(true);
    expect(exchangeRedirectAllowed("staging", null, "academorix://auth/callback")).toBe(false);
    // The installed Tauri app names none.
    expect(exchangeRedirectAllowed("staging", own, undefined)).toBe(true);
  });
});

describe("PKCE is S256 only", () => {
  it("absent means S256; S256 passes; plain and every other spelling are refused", () => {
    expect(challengeMethodAllowed(undefined)).toBe(true);
    expect(challengeMethodAllowed("S256")).toBe(true);
    for (const bad of ["plain", "s256", "S256 ", "SHA256", "", null, 256])
      expect(challengeMethodAllowed(bad)).toBe(false);
  });
});

describe("the typed routes take a JSON body only (auth-read rule)", () => {
  it("JSON passes in any case and with parameters; no header at all passes to the field checks", () => {
    for (const ok of [
      "application/json",
      "application/json; charset=utf-8",
      "Application/JSON",
      " application/json ;charset=UTF-8",
      ["application/json"],
      undefined,
      [],
    ])
      expect(desktopBodyTypeAllowed(ok), String(ok)).toBe(true);
  });

  it("every other body type Encore or a browser could send is refused, and so are two values", () => {
    for (const bad of [
      "application/x-www-form-urlencoded",
      "multipart/form-data; boundary=x",
      "text/plain",
      "text/plain;charset=UTF-8",
      "application/json-patch+json",
      "application/jsonx",
      "text/json",
      "",
      ";",
      ["application/json", "text/plain"],
      ["text/plain"],
    ])
      expect(desktopBodyTypeAllowed(bad), String(bad)).toBe(false);
  });
});

describe("a desktop window on /auth/* is told to use the browser, never 'wrong password'", () => {
  it("knows a desktop window by its Origin", () => {
    for (const o of [
      "app://console",
      "APP://console",
      "tauri://localhost",
      "http://tauri.localhost",
      "https://tauri.localhost",
      "electron://x",
      "file://",
      "chrome-extension://abcdef",
    ])
      expect(isDesktopWindowOrigin(o, TRUSTED)).toBe(true);
  });

  it("a web page, our own app scheme, a hidden or a missing origin is not one", () => {
    for (const o of [
      "https://console.academorix.com",
      "https://elite.academorix.com",
      "http://localhost:3200",
      "https://evil.example",
      "academorix://",
      "null",
      "",
      "   ",
      null,
      undefined,
      "not a url",
    ])
      expect(isDesktopWindowOrigin(o, TRUSTED)).toBe(false);
  });

  it("refuses every unsafe method that carries no credential, whatever the body; safe methods pass", () => {
    for (const m of ["POST", "post", "PUT", "PATCH", "DELETE", "CONNECT", "", null])
      expect(desktopWindowRefused(m, "app://console", TRUSTED, NO_CREDENTIAL)).toBe(true);
    for (const m of ["GET", "HEAD", "OPTIONS", "get"])
      expect(desktopWindowRefused(m, "app://console", TRUSTED, NO_CREDENTIAL)).toBe(false);
    expect(
      desktopWindowRefused("POST", "https://console.academorix.com", TRUSTED, NO_CREDENTIAL),
    ).toBe(false);
  });

  it("an app already signed in with a bearer and no cookie passes on to Better Auth", () => {
    const bearer = { authorization: "Bearer abc.def", hasCookie: false };
    for (const origin of ["app://console", "tauri://localhost", "http://tauri.localhost"])
      for (const m of ["POST", "PUT", "PATCH", "DELETE"])
        expect(desktopWindowRefused(m, origin, TRUSTED, bearer), `${m} ${origin}`).toBe(false);
    for (const authorization of ["Bearer abc", "bearer abc", "BEARER abc", "Bearer   abc  "])
      expect(carriesBearerSession({ authorization, hasCookie: false }), authorization).toBe(true);
  });

  it("no bearer, an empty one, another scheme, or a bearer sent with a cookie is no credential", () => {
    for (const credential of [
      NO_CREDENTIAL,
      { authorization: undefined, hasCookie: false },
      { authorization: "", hasCookie: false },
      { authorization: "Bearer", hasCookie: false },
      { authorization: "Bearer ", hasCookie: false },
      { authorization: "Bearer    ", hasCookie: false },
      { authorization: "Basic dXNlcjpwYXNz", hasCookie: false },
      { authorization: "Bearerabc", hasCookie: false },
      { authorization: "Token abc", hasCookie: false },
      // With a cookie, Better Auth checks the origin itself, and a desktop window fails it.
      { authorization: "Bearer abc.def", hasCookie: true },
      { authorization: null, hasCookie: true },
    ]) {
      const label = `${String(credential.authorization)} cookie=${String(credential.hasCookie)}`;
      expect(carriesBearerSession(credential), label).toBe(false);
      expect(desktopWindowRefused("POST", "app://console", TRUSTED, credential), label).toBe(true);
    }
  });

  it("the answer names the real cause and carries none of the wrong-password codes", () => {
    const body = desktopWindowRefusalBody();
    expect(body.code).toBe(SIGN_IN_WITH_BROWSER_CODE);
    expect(body.message).toMatch(/browser/i);
    // The words the clients read as a wrong password, a wrong code, an expired link or a cancel.
    for (const marker of [
      "INVALID_EMAIL_OR_PASSWORD",
      "INVALID_PASSWORD",
      "USER_NOT_FOUND",
      "SIGNUP_DISABLED",
      "SIGN_UP_DISABLED",
      "INVALID_CODE",
      "INVALID_TWO_FACTOR",
      "OTP",
      "EXPIRED",
      "INVALID_TOKEN",
      "CANCEL",
      "NOT_ALLOWED",
    ])
      expect(body.code.toUpperCase()).not.toContain(marker);
    expect(body.message.toLowerCase()).not.toContain("password");
  });
});

describe("the flag", () => {
  it("is a platform-wide switch: on in development and staging, OFF in production (ACA-761)", () => {
    const def = FLAG_CATALOGUE[DESKTOP_SIGN_IN_FLAG];
    expect(def).toMatchObject({
      kind: "capability",
      type: "boolean",
      default: { development: true, staging: true, production: false },
      tenantOverridable: false,
      userOverridable: false,
    });
  });

  it("is identity.desktopBrowserSignIn; only the store's answer counts", () => {
    expect(DESKTOP_SIGN_IN_FLAG).toBe("identity.desktopBrowserSignIn");
    expect(desktopFlagReadingOf({ on: true, source: "store" })).toBe(true);
    expect(desktopFlagReadingOf({ on: false, source: "store" })).toBe(false);
    expect(desktopFlagReadingOf({ on: true, source: "defaults" })).toBe("unknown");
    expect(desktopFlagReadingOf({ on: false, source: "defaults" })).toBe("unknown");
  });
});
