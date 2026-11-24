import type { IncomingMessage, ServerResponse } from "node:http";
import { describe, expect, it } from "vitest";

import {
  CONFIRM_ROUTE,
  CONSUMING_GET_ROUTES,
  NONCE_COOKIE,
  consumingKindOf,
  handleOneTimeLink,
  parseConfirm,
  verifyUrlFor,
  type LinkKind,
} from "./one-time-links";

/*
 * ACA-2199: a one-time link is never consumed by a GET. One block per link type (magic link, email
 * verification, delete-account confirmation): the GET (and HEAD, and a scanner's second GET) answers a page
 * and hands nothing to Better Auth; only the POST confirm does, and only with the page's nonce (browser) or as
 * JSON (the app).
 */

const KINDS: [LinkKind, string][] = [
  ["magic-link", "/auth/magic-link/verify"],
  ["email-verification", "/auth/verify-email"],
  ["delete-user", "/auth/delete-user/callback"],
];

function fake(opts: {
  method: string;
  url: string;
  headers?: Record<string, string>;
  body?: string;
}) {
  const req = Object.assign(
    (async function* () {
      if (opts.body) yield Buffer.from(opts.body);
    })(),
    { method: opts.method, url: opts.url, headers: { host: "api.test", ...opts.headers } },
  ) as unknown as IncomingMessage;
  const out = { status: 0, headers: {} as Record<string, string>, body: "" };
  const resp = {
    writeHead(status: number, headers: Record<string, string>) {
      out.status = status;
      out.headers = headers;
      return resp;
    },
    end(body?: string) {
      out.body = body ?? "";
    },
  } as unknown as ServerResponse;
  return { req, resp, out };
}

const trust = { isTrustedOrigin: (o: string) => o === "https://console.test" };
const TOKEN = "tok_12345";

describe.each(KINDS)("%s link", (kind, route) => {
  it("a GET answers a page and consumes nothing: it is not handed to Better Auth, twice over", async () => {
    for (let i = 0; i < 2; i++) {
      const { req, resp, out } = fake({
        method: "GET",
        url: `${route}?token=${TOKEN}&callbackURL=${encodeURIComponent("https://console.test/home")}`,
      });
      expect(await handleOneTimeLink(req, resp, trust)).toBe(true);
      expect(out.status).toBe(200);
      expect(out.headers["cache-control"]).toBe("no-store");
      expect(out.headers["referrer-policy"]).toBe("no-referrer");
      expect(out.headers["content-security-policy"]).toContain("default-src 'none'");
      // It sets only the nonce cookie: never a session.
      expect(out.headers["set-cookie"]).toMatch(new RegExp(`^${NONCE_COOKIE}=[\\w-]{20,};`));
      expect(out.headers["set-cookie"]).not.toMatch(/session/i);
      expect(out.body).toContain(`action="${CONFIRM_ROUTE}"`);
      expect(out.body).toContain(`name="kind" value="${kind}"`);
      expect(out.body).toContain(`value="${TOKEN}"`);
      expect(out.body).not.toContain("<script");
    }
  });

  it("a HEAD (a link preview) answers the same headers with no body and consumes nothing", async () => {
    const { req, resp, out } = fake({ method: "HEAD", url: `${route}?token=${TOKEN}` });
    expect(await handleOneTimeLink(req, resp, trust)).toBe(true);
    expect(out.status).toBe(200);
    expect(out.body).toBe("");
  });

  it("the POST confirm with the page's nonce becomes the original verify GET", async () => {
    const nonce = "n".repeat(32);
    const body = new URLSearchParams({
      kind,
      token: TOKEN,
      callbackURL: "https://console.test/home",
      nonce,
    }).toString();
    const { req, resp } = fake({
      method: "POST",
      url: CONFIRM_ROUTE,
      headers: {
        "content-type": "application/x-www-form-urlencoded",
        cookie: `${NONCE_COOKIE}=${nonce}`,
        origin: "https://api.test",
      },
      body,
    });
    expect(await handleOneTimeLink(req, resp, trust)).toBe(false);
    expect(req.method).toBe("GET");
    expect(req.url).toBe(
      `${route}?token=${TOKEN}&callbackURL=${encodeURIComponent("https://console.test/home")}`,
    );
  });

  it("the POST without the nonce cookie, or with another nonce, is refused and consumes nothing", async () => {
    const form = (nonce: string) => new URLSearchParams({ kind, token: TOKEN, nonce }).toString();
    for (const cookie of [undefined, `${NONCE_COOKIE}=other`, `${NONCE_COOKIE}=`]) {
      const { req, resp, out } = fake({
        method: "POST",
        url: CONFIRM_ROUTE,
        headers: {
          "content-type": "application/x-www-form-urlencoded",
          ...(cookie ? { cookie } : {}),
        },
        body: form("n".repeat(32)),
      });
      expect(await handleOneTimeLink(req, resp, trust)).toBe(true);
      expect(out.status).toBe(403);
      expect(req.method).toBe("POST");
    }
    // A form with no nonce field at all.
    const { req, resp, out } = fake({
      method: "POST",
      url: CONFIRM_ROUTE,
      headers: {
        "content-type": "application/x-www-form-urlencoded",
        cookie: `${NONCE_COOKIE}=abc`,
      },
      body: new URLSearchParams({ kind, token: TOKEN }).toString(),
    });
    expect(await handleOneTimeLink(req, resp, trust)).toBe(true);
    expect(out.status).toBe(403);
  });

  it("the app confirms with JSON (no nonce); a cross-site Origin is refused", async () => {
    const ok = fake({
      method: "POST",
      url: CONFIRM_ROUTE,
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ kind, token: TOKEN }),
    });
    expect(await handleOneTimeLink(ok.req, ok.resp, trust)).toBe(false);
    expect(ok.req.url).toBe(`${route}?token=${TOKEN}`);
    const evil = fake({
      method: "POST",
      url: CONFIRM_ROUTE,
      headers: { "content-type": "application/json", origin: "https://evil.test" },
      body: JSON.stringify({ kind, token: TOKEN }),
    });
    expect(await handleOneTimeLink(evil.req, evil.resp, trust)).toBe(true);
    expect(evil.out.status).toBe(403);
    expect(evil.req.method).toBe("POST");
  });

  it("a GET with no token is left to Better Auth (nothing to consume)", async () => {
    const { req, resp } = fake({ method: "GET", url: route });
    expect(await handleOneTimeLink(req, resp, trust)).toBe(false);
  });
});

describe("the confirm request is strict", () => {
  it("refuses an unknown kind, a missing token, other content types and malformed bodies", () => {
    const j = "application/json";
    expect(parseConfirm(j, JSON.stringify({ kind: "reset", token: "t" }))).toBeNull();
    expect(parseConfirm(j, JSON.stringify({ kind: "magic-link" }))).toBeNull();
    expect(parseConfirm(j, JSON.stringify({ kind: "magic-link", token: "" }))).toBeNull();
    expect(parseConfirm(j, "[]")).toBeNull();
    expect(parseConfirm(j, "{")).toBeNull();
    expect(
      parseConfirm("text/plain", JSON.stringify({ kind: "magic-link", token: "t" })),
    ).toBeNull();
    expect(parseConfirm(undefined, "kind=magic-link&token=t")).toBeNull();
    expect(
      parseConfirm(j, JSON.stringify({ kind: "magic-link", token: "x".repeat(600) })),
    ).toBeNull();
  });

  it("an over-long body is refused", async () => {
    const { req, resp, out } = fake({
      method: "POST",
      url: CONFIRM_ROUTE,
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ kind: "magic-link", token: "t", pad: "x".repeat(9000) }),
    });
    expect(await handleOneTimeLink(req, resp, trust)).toBe(true);
    expect(out.status).toBe(400);
  });

  it("only the three consuming routes are guarded, and each maps to its own verify route", () => {
    expect(Object.keys(CONSUMING_GET_ROUTES).sort()).toEqual([
      "/delete-user/callback",
      "/magic-link/verify",
      "/verify-email",
    ]);
    expect(consumingKindOf("/auth/reset-password/abc")).toBeNull();
    expect(consumingKindOf("/auth/sign-in/email")).toBeNull();
    expect(verifyUrlFor({ kind: "magic-link", token: "a b", callbackURL: "" })).toBe(
      "/auth/magic-link/verify?token=a+b",
    );
  });
});
