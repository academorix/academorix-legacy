import { readFileSync } from "node:fs";
import { IncomingMessage, ServerResponse } from "node:http";
import { Socket } from "node:net";

import { describe, expect, it } from "vitest";

import {
  cookieName,
  expireLegacySessionCookies,
  expiriesBeside,
  isSessionRoute,
  legacyCookieExpiries,
  removesCookie,
  setsCookie,
} from "../functions/legacy-session-cookie.function";

function response(): ServerResponse {
  return new ServerResponse(new IncomingMessage(new Socket()));
}

/** What the response will send as `Set-Cookie`, in order. */
function sentCookies(resp: ServerResponse): string[] {
  const v = resp.getHeader("set-cookie");
  if (Array.isArray(v)) return v;
  return typeof v === "string" ? [v] : [];
}

const DOMAIN = "academorix.com";
const TOKEN = "__Secure-better-auth.session_token";
const DATA = "__Secure-better-auth.session_data";
const NOW = Date.parse("2026-11-29T12:00:00Z");

/** Better Auth's answer to a passkey-first sign-in (setHeader, then writeHead(status)). */
const PASSKEY_SIGN_IN = [
  `${TOKEN}=tok.sig; Max-Age=604800; Domain=${DOMAIN}; Path=/; HttpOnly; Secure; SameSite=Lax`,
  `${DATA}=cache; Max-Age=300; Domain=${DOMAIN}; Path=/; HttpOnly; Secure; SameSite=Lax`,
  "better-auth.passkey_challenge=; Max-Age=0; Path=/; HttpOnly; Secure; SameSite=Lax",
];

/** Better Auth's answer to a sign-out: every session cookie expired on the shared domain. */
const SIGN_OUT = [
  `${TOKEN}=; Max-Age=0; Domain=${DOMAIN}; Path=/; HttpOnly; Secure; SameSite=Lax`,
  `${DATA}=; Max-Age=0; Domain=${DOMAIN}; Path=/; HttpOnly; Secure; SameSite=Lax`,
  `__Secure-better-auth.dont_remember=; Max-Age=0; Domain=${DOMAIN}; Path=/; HttpOnly; Secure`,
];

/** Run one `/auth/*` answer through the interceptor the way api.ts does; the cookies it sends. */
function answer(own: string[], status = 200): string[] {
  const resp = response();
  expireLegacySessionCookies(resp, legacyCookieExpiries(DOMAIN), () => NOW);
  if (own.length) resp.setHeader("Set-Cookie", own);
  resp.writeHead(status);
  return sentCookies(resp);
}

type Jar = Map<string, string>;

/**
 * A browser applying an answer's cookies in order. `keyOf` decides which headers name the same
 * cookie: name + Domain for the API's own host, name alone for a Worker that drops `Domain` (Ops).
 */
function apply(jar: Jar, cookies: readonly string[], keyOf: (c: string) => string): Jar {
  const next = new Map(jar);
  for (const c of cookies) {
    if (setsCookie(c, NOW)) next.set(keyOf(c), c.split(";", 1)[0] ?? "");
    else if (removesCookie(c, NOW)) next.delete(keyOf(c));
  }
  return next;
}
const domainOf = (c: string) =>
  /;\s*domain\s*=\s*([^;]+)/i.exec(c)?.[1]?.trim().toLowerCase() ?? "(host)";
const byNameAndDomain = (c: string) => `${cookieName(c)}@${domainOf(c)}`;
const byName = (c: string) => cookieName(c);

describe("legacy host-only session cookie", () => {
  it("sends nothing when the live cookie is host-only", () => {
    expect(legacyCookieExpiries("")).toEqual([]);
  });

  it("expires the host-only copy: same name, no Domain, Max-Age=0, Secure, HttpOnly", () => {
    const list = legacyCookieExpiries(DOMAIN);
    const token = list.find((c) => c.startsWith(`${TOKEN}=`));
    expect(token).toBeDefined();
    expect(token).toContain("Max-Age=0");
    expect(token).toContain("Path=/");
    expect(token).toContain("Secure");
    expect(token).toContain("HttpOnly");
    // A Domain attribute would target the shared cookie and sign everyone out.
    for (const c of list) expect(c.toLowerCase()).not.toContain("domain=");
  });

  it("covers sign-in, sign-out and callbacks only", () => {
    expect(isSessionRoute("/auth/sign-in/email")).toBe(true);
    expect(isSessionRoute("/auth/sign-in/social?x=1")).toBe(true);
    expect(isSessionRoute("/auth/sign-out")).toBe(true);
    expect(isSessionRoute("/auth/callback/google")).toBe(true);
    expect(isSessionRoute("/auth/passkey/verify-authentication")).toBe(true);
    expect(isSessionRoute("/auth/get-session")).toBe(false);
    expect(isSessionRoute("/auth/passkey/list-user-passkeys")).toBe(false);
  });

  it("keeps the handler's own cookie when it uses setHeader, without an expiry of its name", () => {
    const resp = response();
    const expiries = legacyCookieExpiries(DOMAIN);
    expireLegacySessionCookies(resp, expiries);
    resp.setHeader("Set-Cookie", [`${TOKEN}=abc; Domain=${DOMAIN}`]);
    resp.writeHead(200);
    const sent = sentCookies(resp);
    expect(sent[0]).toBe(`${TOKEN}=abc; Domain=${DOMAIN}`);
    expect(sent).toHaveLength(expiries.length); // its own cookie + every expiry but its name's
    expect(sent.filter((c) => cookieName(c) === TOKEN)).toHaveLength(1);
  });

  it("keeps the handler's own cookie when it passes headers to writeHead", () => {
    const resp = response();
    const expiries = legacyCookieExpiries(DOMAIN);
    expireLegacySessionCookies(resp, expiries);
    const headers = { "set-cookie": [`a=1; Domain=${DOMAIN}`] };
    resp.writeHead(200, headers);
    expect(headers["set-cookie"]).toHaveLength(1 + expiries.length);
    expect(headers["set-cookie"][0]).toBe(`a=1; Domain=${DOMAIN}`);
  });

  it("leaves out the expiry of a name set through writeHead's headers, as an object or a raw list", () => {
    const live = `${TOKEN}=tok.sig; Max-Age=60; Domain=${DOMAIN}; Path=/`;
    const resp = response();
    expireLegacySessionCookies(resp, legacyCookieExpiries(DOMAIN), () => NOW);
    const bag = { "Set-Cookie": [live] };
    resp.writeHead(200, bag);
    expect(bag["Set-Cookie"][0]).toBe(live);
    expect(bag["Set-Cookie"].filter((c) => cookieName(c) === TOKEN)).toEqual([live]);

    const raw = response();
    expireLegacySessionCookies(raw, legacyCookieExpiries(DOMAIN), () => NOW);
    const list: string[] = ["content-type", "application/json", "set-cookie", live];
    raw.writeHead(200, list);
    const cookies = list.filter(
      (_, i) => i % 2 === 1 && list[i - 1]?.toLowerCase() === "set-cookie",
    );
    expect(cookies.filter((c) => cookieName(c) === TOKEN)).toEqual([live]);
    expect(cookies.length).toBe(legacyCookieExpiries(DOMAIN).length);
  });
});

describe("one response never sets and deletes the same cookie (ACA-2707)", () => {
  it("a passkey verify-authentication answer carries no expiry for the live names", () => {
    const sent = answer(PASSKEY_SIGN_IN);
    for (const live of [TOKEN, DATA]) {
      const mine = sent.filter((c) => cookieName(c) === live);
      expect(mine).toHaveLength(1);
      expect(setsCookie(mine[0] ?? "", NOW)).toBe(true);
      expect(sent.some((c) => cookieName(c) === live && removesCookie(c, NOW))).toBe(false);
    }
    // The handler's own cookies come first and unchanged.
    expect(sent.slice(0, PASSKEY_SIGN_IN.length)).toEqual(PASSKEY_SIGN_IN);
  });

  it("passkey-first sign-in ends with a session cookie, on the API's host and behind Ops' renaming", () => {
    const sent = answer(PASSKEY_SIGN_IN);
    const direct = apply(new Map(), sent, byNameAndDomain);
    expect(direct.get(`${TOKEN}@${DOMAIN}`)).toBe(`${TOKEN}=tok.sig`);
    // A Worker that drops Domain keys the cookie by name alone: the set must survive there too.
    const collapsed = apply(new Map(), sent, byName);
    expect(collapsed.get(TOKEN)).toBe(`${TOKEN}=tok.sig`);
  });

  it("a genuine sign-out still expires the session cookie, the shared one and the host-only copy", () => {
    const sent = answer(SIGN_OUT);
    const held: Jar = new Map([
      [`${TOKEN}@${DOMAIN}`, `${TOKEN}=live`],
      [`${TOKEN}@(host)`, `${TOKEN}=stale`],
    ]);
    const after = apply(held, sent, byNameAndDomain);
    expect(after.has(`${TOKEN}@${DOMAIN}`)).toBe(false);
    expect(after.has(`${TOKEN}@(host)`)).toBe(false);
    // Every legacy expiry rides along: nothing in a sign-out sets a value.
    expect(sent).toHaveLength(SIGN_OUT.length + legacyCookieExpiries(DOMAIN).length);
    const ops = apply(new Map([[TOKEN, `${TOKEN}=live`]]), sent, byName);
    expect(ops.has(TOKEN)).toBe(false);
  });

  it("legacy cleanup still expires every name the answer does not set", () => {
    // A sign-in that sets the token only: the other five names are still cleaned up.
    const tokenOnly = answer([PASSKEY_SIGN_IN[0] ?? ""]);
    const expired = tokenOnly.filter((c) => removesCookie(c, NOW)).map(cookieName);
    expect(expired).toEqual([
      DATA,
      "__Secure-better-auth.dont_remember",
      "better-auth.session_token",
      "better-auth.session_data",
      "better-auth.dont_remember",
    ]);
    // A refused sign-in sets nothing: every legacy expiry goes out.
    const refused = answer([], 401);
    expect(refused).toEqual(legacyCookieExpiries(DOMAIN));
  });

  it("an empty or already-expired cookie of the name does not hold its expiry back", () => {
    const expiries = legacyCookieExpiries(DOMAIN);
    expect(expiriesBeside([`${TOKEN}=; Domain=${DOMAIN}`], expiries, NOW)).toEqual(expiries);
    expect(
      expiriesBeside(
        [`${TOKEN}=x; Expires=Thu, 01 Jan 1970 00:00:00 GMT; Domain=${DOMAIN}`],
        expiries,
        NOW,
      ),
    ).toEqual(expiries);
    expect(expiriesBeside([`${TOKEN}=x; Max-Age=60`], expiries, NOW)).toHaveLength(
      expiries.length - 1,
    );
  });

  it("reads Max-Age before Expires (RFC 6265 §5.3)", () => {
    expect(removesCookie("a=1; Max-Age=0", NOW)).toBe(true);
    expect(removesCookie("a=1; Max-Age=-5", NOW)).toBe(true);
    expect(removesCookie("a=1; Max-Age=60; Expires=Thu, 01 Jan 1970 00:00:00 GMT", NOW)).toBe(
      false,
    );
    expect(removesCookie("a=1; Expires=Thu, 01 Jan 1970 00:00:00 GMT", NOW)).toBe(true);
    expect(removesCookie("a=1; Expires=Fri, 01 Jan 2100 00:00:00 GMT", NOW)).toBe(false);
    expect(removesCookie("a=1; Max-Age=soon", NOW)).toBe(false);
    expect(removesCookie("a=1; Path=/", NOW)).toBe(false);
    expect(setsCookie("a=1; Path=/", NOW)).toBe(true);
    expect(setsCookie('a=""; Path=/', NOW)).toBe(false);
    expect(cookieName(" a.b =1; Path=/")).toBe("a.b");
  });

  it("the passkey step-up is outside /auth/*: it mints no session and declares no cookie", () => {
    expect(isSessionRoute("/identity/me/step-up/passkey/options")).toBe(false);
    expect(isSessionRoute("/identity/me/step-up/passkey/verify")).toBe(false);
    expect(isSessionRoute("/identity/me/step-up/passkey/failed")).toBe(false);
    const src = readFileSync(
      new URL("../../step_up/actions/step-up-passkey.action.ts", import.meta.url),
      "utf8",
    );
    const paths = [...src.matchAll(/path:\s*"([^"]+)"/g)].map((m) => m[1]);
    expect(paths).toEqual([
      "/identity/me/step-up/passkey/options",
      "/identity/me/step-up/passkey/verify",
      // The browser's report of a failed ceremony (ACA-2707): a security event, never a session.
      "/identity/me/step-up/passkey/failed",
    ]);
    // A typed Encore endpoint can only answer a header it declares; these declare none.
    expect(src).not.toMatch(/set-cookie|setCookie|Header<"Set/i);
  });
});
