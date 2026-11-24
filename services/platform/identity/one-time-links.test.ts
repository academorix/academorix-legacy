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
      expect(out.headers["content-security-policy"]).toContain("frame-ancestors 'none'");
      // form-action is re-checked on the confirm's 302 to the callbackURL host: it must not be set (CTO read).
      expect(out.headers["content-security-policy"]).not.toMatch(/form-action/i);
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

describe("every spelling of a consuming route and every method is safe", () => {
  const VARIANTS = [
    "/auth/magic-link/verify/",
    "/auth//magic-link/verify",
    "/auth/magic-link//verify",
    "/auth/magic-link%2Fverify",
    "/auth/magic-link%252Fverify",
    "/auth/Magic-Link/VERIFY",
    "/auth/./magic-link/verify",
    "/auth/x/../magic-link/verify",
    "/auth/%2e/magic-link/verify",
    "/auth\\magic-link\\verify",
    "/auth/verify-email/",
    "/auth//VERIFY-EMAIL",
    "/auth/delete-user/callback/",
  ];
  it.each(VARIANTS)("a GET on %s answers the page and is not handed on", async (path) => {
    const { req, resp, out } = fake({ method: "GET", url: `${path}?token=${TOKEN}` });
    expect(await handleOneTimeLink(req, resp, trust)).toBe(true);
    expect(out.status).toBe(200);
    expect(out.body).toContain(`action="${CONFIRM_ROUTE}"`);
  });

  it.each(["POST", "PUT", "PATCH", "DELETE", "OPTIONS", "post"])(
    "%s on a consuming route is refused with 405 and not handed on, in any content type",
    async (method) => {
      for (const [, route] of KINDS)
        for (const ct of ["application/json", "application/x-www-form-urlencoded", "text/plain"]) {
          const { req, resp, out } = fake({
            method,
            url: `${route}?token=${TOKEN}`,
            headers: { "content-type": ct },
            body: `token=${TOKEN}`,
          });
          expect(await handleOneTimeLink(req, resp, trust)).toBe(true);
          expect(out.status).toBe(405);
          expect(out.headers.allow).toBe("GET, HEAD");
        }
    },
  );

  it("the confirm route itself is read in every spelling", async () => {
    for (const path of [
      CONFIRM_ROUTE,
      `${CONFIRM_ROUTE}/`,
      "/auth//links/confirm",
      "/Auth/Links/Confirm",
    ]) {
      const { req, resp } = fake({
        method: "POST",
        url: path,
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ kind: "magic-link", token: TOKEN }),
      });
      expect(await handleOneTimeLink(req, resp, trust)).toBe(false);
      expect(req.url).toBe(`/auth/magic-link/verify?token=${TOKEN}`);
    }
  });
});

describe("the confirm POST under every content type", () => {
  const body = { kind: "email-verification", token: TOKEN };
  const form = new URLSearchParams({ ...body, nonce: "q".repeat(30) }).toString();
  const run = async (contentType: string | undefined, raw: string, cookie?: string) => {
    const { req, resp, out } = fake({
      method: "POST",
      url: CONFIRM_ROUTE,
      headers: {
        ...(contentType ? { "content-type": contentType } : {}),
        ...(cookie ? { cookie } : {}),
      },
      body: raw,
    });
    const answered = await handleOneTimeLink(req, resp, trust);
    return { answered, req, out };
  };

  it("takes a form (any case, with a charset) only with the matching nonce cookie", async () => {
    for (const ct of [
      "application/x-www-form-urlencoded",
      "Application/X-WWW-Form-Urlencoded; charset=UTF-8",
    ]) {
      const ok = await run(ct, form, `${NONCE_COOKIE}=${"q".repeat(30)}`);
      expect(ok.answered).toBe(false);
      expect(ok.req.url).toBe(`/auth/verify-email?token=${TOKEN}`);
      const bad = await run(ct, form);
      expect(bad.answered).toBe(true);
      expect(bad.out.status).toBe(403);
    }
  });

  it("takes JSON (any case, with a charset) with no nonce", async () => {
    for (const ct of ["application/json", "Application/JSON; charset=utf-8"]) {
      const ok = await run(ct, JSON.stringify(body));
      expect(ok.answered).toBe(false);
      expect(ok.req.url).toBe(`/auth/verify-email?token=${TOKEN}`);
    }
  });

  it("refuses multipart, text, XML, no content type and a mismatched body, handing nothing on", async () => {
    const jsonBody = JSON.stringify(body);
    for (const [ct, raw] of [
      [
        "multipart/form-data; boundary=x",
        `--x\r\nContent-Disposition: form-data; name="token"\r\n\r\n${TOKEN}\r\n--x--`,
      ],
      ["text/plain", jsonBody],
      ["application/xml", "<a/>"],
      ["application/json-patch+json", jsonBody],
      [undefined, jsonBody],
      ["application/json", form], // JSON type, form body
      ["application/x-www-form-urlencoded", jsonBody], // form type, JSON body
    ] as [string | undefined, string][]) {
      const r = await run(ct, raw, `${NONCE_COOKIE}=${"q".repeat(30)}`);
      expect(r.answered, String(ct)).toBe(true);
      expect(r.out.status, String(ct)).toBeGreaterThanOrEqual(400);
      expect(r.req.method).toBe("POST");
    }
  });

  it("a form that repeats a field cannot smuggle a second token: the one parsed is the one used", async () => {
    const dup = `kind=magic-link&token=A&token=B&nonce=${"q".repeat(30)}`;
    const r = await run(
      "application/x-www-form-urlencoded",
      dup,
      `${NONCE_COOKIE}=${"q".repeat(30)}`,
    );
    expect(r.answered).toBe(false);
    expect(r.req.url).toBe("/auth/magic-link/verify?token=B");
    expect((r.req.url ?? "").match(/token=/g)).toHaveLength(1);
  });

  it("a query string on the confirm POST is ignored: only the body decides", async () => {
    const { req, resp } = fake({
      method: "POST",
      url: `${CONFIRM_ROUTE}?token=EVIL&kind=delete-user`,
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    expect(await handleOneTimeLink(req, resp, trust)).toBe(false);
    expect(req.url).toBe(`/auth/verify-email?token=${TOKEN}`);
  });
});

describe("the page's own form, as a real browser sends it", () => {
  // The page is `no-referrer`, and under that policy a browser serialises a POST's Origin as "null". The form
  // must still work (the nonce cookie proves the page); a nonce-less JSON call with an opaque origin must not.
  const form = (kind: LinkKind, nonce: string) =>
    new URLSearchParams({ kind, token: TOKEN, callbackURL: "", nonce }).toString();

  it.each(KINDS)(
    "%s: the form POST with Origin: null and the nonce is accepted, replayed with no Origin or Referer",
    async (kind, route) => {
      const nonce = "q".repeat(32);
      const { req, resp } = fake({
        method: "POST",
        url: CONFIRM_ROUTE,
        headers: {
          "content-type": "application/x-www-form-urlencoded",
          cookie: `${NONCE_COOKIE}=${nonce}; better-auth.session_token=s`,
          origin: "null",
          referer: "https://api.test/auth/magic-link/verify?token=x",
        },
        body: form(kind, nonce),
      });
      expect(await handleOneTimeLink(req, resp, trust)).toBe(false);
      expect(req.method).toBe("GET");
      expect(req.url).toBe(`${route}?token=${TOKEN}`);
      expect(req.headers.origin).toBeUndefined();
      expect(req.headers.referer).toBeUndefined();
      expect(req.headers["content-type"]).toBeUndefined();
    },
  );

  it("Origin: null without the nonce cookie, or with a JSON body (no nonce), is refused", async () => {
    const noCookie = fake({
      method: "POST",
      url: CONFIRM_ROUTE,
      headers: { "content-type": "application/x-www-form-urlencoded", origin: "null" },
      body: form("magic-link", "q".repeat(32)),
    });
    expect(await handleOneTimeLink(noCookie.req, noCookie.resp, trust)).toBe(true);
    expect(noCookie.out.status).toBe(403);
    const opaqueJson = fake({
      method: "POST",
      url: CONFIRM_ROUTE,
      headers: { "content-type": "application/json", origin: "null" },
      body: JSON.stringify({ kind: "magic-link", token: TOKEN }),
    });
    expect(await handleOneTimeLink(opaqueJson.req, opaqueJson.resp, trust)).toBe(true);
    expect(opaqueJson.out.status).toBe(403);
    expect(opaqueJson.req.method).toBe("POST");
  });
});

describe("the rewrite works on Encore's own raw request", () => {
  // encore.dev's RawRequest has getter-only `method` and `headers` (and a `url` setter). Assigning them throws,
  // which was a 500 on every confirm under `encore run` while plain-object fakes passed.
  class ReadOnlyRequest {
    private readonly h: Record<string, string>;
    private u: string;
    constructor(
      private readonly m: string,
      url: string,
      headers: Record<string, string>,
      private readonly body: string,
    ) {
      this.u = url;
      this.h = Object.freeze({ host: "api.test", ...headers }) as Record<string, string>;
    }
    get method() {
      return this.m;
    }
    get headers() {
      return this.h;
    }
    get url() {
      return this.u;
    }
    set url(v: string) {
      this.u = v;
    }
    get rawHeaders() {
      return Object.entries(this.headers).flat();
    }
    async *[Symbol.asyncIterator]() {
      yield Buffer.from(this.body);
    }
  }

  it.each(KINDS)(
    "%s: the confirm becomes the verify GET without assigning to a getter",
    async (kind, route) => {
      const nonce = "r".repeat(32);
      const req = new ReadOnlyRequest(
        "POST",
        CONFIRM_ROUTE,
        {
          "content-type": "application/x-www-form-urlencoded",
          cookie: `${NONCE_COOKIE}=${nonce}`,
          origin: "null",
          referer: "https://api.test/x",
        },
        new URLSearchParams({ kind, token: TOKEN, nonce }).toString(),
      ) as unknown as IncomingMessage;
      const { resp } = fake({ method: "GET", url: "/" });
      expect(await handleOneTimeLink(req, resp, trust)).toBe(false);
      expect(req.method).toBe("GET");
      expect(req.url).toBe(`${route}?token=${TOKEN}`);
      expect(req.headers.origin).toBeUndefined();
      expect(req.headers.referer).toBeUndefined();
      expect(req.headers["content-type"]).toBeUndefined();
      expect(req.headers.cookie).toBe(`${NONCE_COOKIE}=${nonce}`);
      // RawRequest derives rawHeaders from `this.headers`: it sees the rewritten set too.
      expect((req as unknown as { rawHeaders: string[] }).rawHeaders).not.toContain("origin");
    },
  );
});
