import { IncomingMessage, ServerResponse } from "node:http";
import { Socket } from "node:net";

import { describe, expect, it } from "vitest";

import {
  expireLegacySessionCookies,
  isSessionRoute,
  legacyCookieExpiries,
} from "../functions/legacy-session-cookie.function";

function response(): ServerResponse {
  return new ServerResponse(new IncomingMessage(new Socket()));
}

describe("legacy host-only session cookie", () => {
  it("sends nothing when the live cookie is host-only", () => {
    expect(legacyCookieExpiries("")).toEqual([]);
  });

  it("expires the host-only copy: same name, no Domain, Max-Age=0, Secure, HttpOnly", () => {
    const list = legacyCookieExpiries("academorix.com");
    const token = list.find((c) => c.startsWith("__Secure-better-auth.session_token="));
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
    expect(isSessionRoute("/auth/get-session")).toBe(false);
    expect(isSessionRoute("/auth/passkey/list-user-passkeys")).toBe(false);
  });

  it("keeps the handler's own cookie when it uses setHeader", () => {
    const resp = response();
    const expiries = legacyCookieExpiries("academorix.com");
    expireLegacySessionCookies(resp, expiries);
    resp.setHeader("Set-Cookie", ["__Secure-better-auth.session_token=abc; Domain=academorix.com"]);
    resp.writeHead(200);
    const sent = resp.getHeader("set-cookie") as string[];
    expect(sent[0]).toContain("Domain=academorix.com");
    expect(sent).toHaveLength(1 + expiries.length);
  });

  it("keeps the handler's own cookie when it passes headers to writeHead", () => {
    const resp = response();
    const expiries = legacyCookieExpiries("academorix.com");
    expireLegacySessionCookies(resp, expiries);
    const headers = { "set-cookie": ["a=1; Domain=academorix.com"] };
    resp.writeHead(200, headers);
    expect(headers["set-cookie"]).toHaveLength(1 + expiries.length);
    expect(headers["set-cookie"][0]).toBe("a=1; Domain=academorix.com");
  });
});
