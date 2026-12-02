import type { IncomingMessage, ServerResponse } from "node:http";
import { ACADEMORIX_AUTH_SERVER } from "@academorix/identity/server";
import { describe, expect, it } from "vitest";

import {
  CONFIRM_ROUTE,
  CONSUMING_GET_ROUTES,
  AUTH_BASE_PATH,
  NONCE_COOKIE,
  FRAGMENT_SCRIPT_HASH,
  consumingKindOf,
  fragmentFormOf,
  handleOneTimeLink,
  nonceCookieFor,
  parseConfirm,
  replaceRequest,
  type LinkBrowser,
  verifyUrlFor,
  type LinkKind,
} from "../functions/one-time-links.function";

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

const TOKEN = "tok_12345";
/** The page's nonce cookie for TOKEN's link (one per link, ACA-2233). */
const nonceCookie = nonceCookieFor(TOKEN);
/** A link nobody's browser asked for, still unused (the store's answers; one-time-link-browser.ts in the app). */
const links = (browser: LinkBrowser = "unbound", live = true) => ({
  browserOf: async () => browser,
  isLive: async () => live,
});
const trust = { isTrustedOrigin: (o: string) => o === "https://console.test", links: links() };

describe.each(KINDS)("%s link", (kind, route) => {
  it("a GET answers a page and consumes nothing: it is not handed to Better Auth, twice over", async () => {
    for (let i = 0; i < 2; i++) {
      // ACA-2952: the emailed link's token is in the fragment, which never reaches the server.
      const { req, resp, out } = fake({
        method: "GET",
        url: `${route}?callbackURL=${encodeURIComponent("https://console.test/home")}`,
      });
      expect(await handleOneTimeLink(req, resp, trust)).toBe(true);
      expect(out.status).toBe(200);
      expect(out.headers["cache-control"]).toBe("no-store");
      expect(out.headers["referrer-policy"]).toBe("no-referrer");
      expect(out.headers["content-security-policy"]).toContain("default-src 'none'");
      expect(out.headers["content-security-policy"]).toContain("frame-ancestors 'none'");
      // Its one script, by hash only: nothing else runs.
      expect(out.headers["content-security-policy"]).toContain(
        `script-src '${FRAGMENT_SCRIPT_HASH}'`,
      );
      // form-action is re-checked on the confirm's 302 to the callbackURL host: it must not be set (CTO read).
      expect(out.headers["content-security-policy"]).not.toMatch(/form-action/i);
      // It sets only the page's nonce cookie: never a session.
      const page = /name="page" value="([\w-]{32})"/.exec(out.body)?.[1];
      expect(page).toBeTruthy();
      expect(out.headers["set-cookie"]).toMatch(
        new RegExp(`^${nonceCookieFor(page!)}=[\\w-]{20,};`),
      );
      expect(out.headers["set-cookie"]).not.toMatch(/session/i);
      expect(out.body).toContain(`action="${CONFIRM_ROUTE}"`);
      expect(out.body).toContain(`name="kind" value="${kind}"`);
      // The page the server sends never holds a token: the fragment script fills it in.
      expect(out.body).toContain('id="otl-token" value=""');
      expect(out.body).toContain("location.hash");
      expect(out.body).toContain("history.replaceState");
    }
  });

  it("a HEAD (a link preview) answers the same headers with no body and consumes nothing", async () => {
    const { req, resp, out } = fake({ method: "HEAD", url: route });
    expect(await handleOneTimeLink(req, resp, trust)).toBe(true);
    expect(out.status).toBe(200);
    expect(out.body).toBe("");
  });

  it("an old link (the token in the query) gets ONE no-store redirect to the fragment form and is not handed on", async () => {
    const logged: string[] = [];
    const spies = (["log", "info", "warn", "error", "debug"] as const).map((m) => {
      const orig = console[m];
      console[m] = (...a: unknown[]) => void logged.push(a.map(String).join(" "));
      return () => (console[m] = orig);
    });
    try {
      for (const method of ["GET", "HEAD"]) {
        const cb = encodeURIComponent("https://console.test/home");
        const { req, resp, out } = fake({
          method,
          url: `${route}?token=${TOKEN}&callbackURL=${cb}`,
        });
        expect(await handleOneTimeLink(req, resp, trust)).toBe(true);
        expect(out.status).toBe(302);
        expect(out.headers["cache-control"]).toBe("no-store");
        expect(out.headers["referrer-policy"]).toBe("no-referrer");
        expect(out.headers.location).toBe(`${route}?callbackURL=${cb}#token=${TOKEN}`);
        expect(out.headers["set-cookie"]).toBeUndefined();
        expect(out.body).toBe("");
        expect(req.method).toBe(method);
      }
    } finally {
      for (const undo of spies) undo();
    }
    // The value is never logged.
    expect(logged.join("\n")).not.toContain(TOKEN);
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
        cookie: `${nonceCookie}=${nonce}`,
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
    for (const cookie of [undefined, `${nonceCookie}=other`, `${nonceCookie}=`]) {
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
        cookie: `${nonceCookie}=abc`,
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

  it("the redirect's fragment form keeps the other query keys and drops nothing else", () => {
    expect(fragmentFormOf(route, `?token=${TOKEN}&callbackURL=x`)).toBe(
      `${route}?callbackURL=x#token=${TOKEN}`,
    );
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
    // ACA-2233 item 3: the exact routes after the base path, never a suffix of another route.
    expect(AUTH_BASE_PATH).toBe(ACADEMORIX_AUTH_SERVER.basePath);
    for (const [route, kind] of Object.entries(CONSUMING_GET_ROUTES))
      expect(consumingKindOf(`${AUTH_BASE_PATH}${route}`)).toBe(kind);
    for (const other of [
      "/auth/email-otp/verify-email",
      "/auth/x/verify-email",
      "/auth/two-factor/magic-link/verify",
      "/auth/oauth/delete-user/callback",
      "/verify-email",
      "/other/auth/verify-email",
    ])
      expect(consumingKindOf(other), other).toBeNull();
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
  it.each(VARIANTS)(
    "a GET on %s answers the page or the redirect and is not handed on",
    async (path) => {
      const page = fake({ method: "GET", url: path });
      expect(await handleOneTimeLink(page.req, page.resp, trust)).toBe(true);
      expect(page.out.status).toBe(200);
      expect(page.out.body).toContain(`action="${CONFIRM_ROUTE}"`);
      const old = fake({ method: "GET", url: `${path}?token=${TOKEN}` });
      expect(await handleOneTimeLink(old.req, old.resp, trust)).toBe(true);
      expect(old.out.status).toBe(302);
      expect(old.out.headers.location).toContain(`#token=${TOKEN}`);
      expect(old.out.headers.location).not.toContain(`?token=`);
    },
  );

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
      const ok = await run(ct, form, `${nonceCookie}=${"q".repeat(30)}`);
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
      const r = await run(ct, raw, `${nonceCookie}=${"q".repeat(30)}`);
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
      `${nonceCookieFor("B")}=${"q".repeat(30)}`,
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
          cookie: `${nonceCookie}=${nonce}; better-auth.session_token=s`,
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
    // Like Encore's RawRequest: the derived views are computed once and cached.
    _rawHeaders: string[] | undefined;
    get rawHeaders() {
      this._rawHeaders ??= Object.entries(this.headers).flat();
      return this._rawHeaders;
    }
    _headersDistinct: Record<string, string[]> | undefined;
    get headersDistinct() {
      this._headersDistinct ??= Object.fromEntries(
        Object.entries(this.headers).map(([k, v]) => [k, [v]]),
      );
      return this._headersDistinct;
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
          cookie: `${nonceCookie}=${nonce}`,
          origin: "null",
          referer: "https://api.test/x",
        },
        new URLSearchParams({ kind, token: TOKEN, nonce }).toString(),
      ) as unknown as IncomingMessage;
      // Something read the derived views BEFORE the rewrite: Encore has cached them, Origin included.
      expect(req.rawHeaders).toContain("origin");
      expect(req.headersDistinct.origin).toEqual(["null"]);
      const { resp } = fake({ method: "GET", url: "/" });
      expect(await handleOneTimeLink(req, resp, trust)).toBe(false);
      expect(req.method).toBe("GET");
      expect(req.url).toBe(`${route}?token=${TOKEN}`);
      expect(req.headers.origin).toBeUndefined();
      expect(req.headers.referer).toBeUndefined();
      expect(req.headers["content-type"]).toBeUndefined();
      expect(req.headers.cookie).toBe(`${nonceCookie}=${nonce}`);
      // The cached views are replaced too (ACA-2233 item 5): nothing reads the old Origin afterwards.
      expect(req.rawHeaders).not.toContain("origin");
      expect(req.rawHeaders).not.toContain("referer");
      expect(req.headersDistinct.origin).toBeUndefined();
      expect(req.headersDistinct.cookie).toEqual([`${nonceCookie}=${nonce}`]);
    },
  );
});

describe("replaceRequest on a plain Node request", () => {
  it("replaces method, url, headers and the raw views a Node request keeps as data", async () => {
    const { IncomingMessage: NodeRequest } = await import("node:http");
    const { Socket } = await import("node:net");
    const req = new NodeRequest(new Socket());
    req.method = "POST";
    req.url = CONFIRM_ROUTE;
    req.rawHeaders = ["host", "api.test", "origin", "null", "content-type", "text/plain"];
    // As the HTTP parser leaves a request: Node 24.22 builds `headers` from `rawHeaders` only up to
    // the header count the parser recorded, so a hand-made request sets the parsed view too.
    req.headers = { host: "api.test", origin: "null", "content-type": "text/plain" };
    expect(req.headers.origin).toBe("null");
    replaceRequest(req, {
      method: "GET",
      url: "/auth/verify-email?token=t",
      headers: { host: "api.test" },
    });
    expect(req.method).toBe("GET");
    expect(req.url).toBe("/auth/verify-email?token=t");
    expect(req.headers).toEqual({ host: "api.test" });
    expect(req.rawHeaders).toEqual(["host", "api.test"]);
    expect(req.headersDistinct).toEqual({ host: ["api.test"] });
  });
});

describe("each link has its own nonce cookie (ACA-2233)", () => {
  it("a second link's page never replaces the first page's nonce", async () => {
    // ACA-2952: the server never sees the token on the GET, so the cookie is per PAGE (a random id).
    const pageOf = async () => {
      const { req, resp, out } = fake({ method: "GET", url: "/auth/magic-link/verify" });
      await handleOneTimeLink(req, resp, trust);
      const [name, value] = out.headers["set-cookie"]!.split(";")[0]!.split("=");
      const page = /name="page" value="([\w-]{32})"/.exec(out.body)![1]!;
      return { name: name!, value: value!, page };
    };
    const a = await pageOf();
    const b = await pageOf();
    expect(a.name).toBe(nonceCookieFor(a.page));
    expect(b.name).toBe(nonceCookieFor(b.page));
    expect(a.name).not.toBe(b.name);
    expect(a.name.startsWith(`${NONCE_COOKIE}-`)).toBe(true);
    // The browser holds both; the first tab's button still works, and only with its own nonce.
    const press = async (token: string, page: string, nonce: string) => {
      const { req, resp, out } = fake({
        method: "POST",
        url: CONFIRM_ROUTE,
        headers: {
          "content-type": "application/x-www-form-urlencoded",
          cookie: `${a.name}=${a.value}; ${b.name}=${b.value}`,
          origin: "null",
        },
        body: new URLSearchParams({ kind: "magic-link", token, page, nonce }).toString(),
      });
      return { answered: await handleOneTimeLink(req, resp, trust), req, out };
    };
    const first = await press("token-a", a.page, a.value);
    expect(first.answered).toBe(false);
    expect(first.req.url).toBe("/auth/magic-link/verify?token=token-a");
    const crossed = await press("token-a", a.page, b.value);
    expect(crossed.answered).toBe(true);
    expect(crossed.out.status).toBe(403);
  });

  it("a page served before ACA-2952 (cookie named by the token, no page id) still confirms", async () => {
    const nonce = "p".repeat(32);
    const { req, resp } = fake({
      method: "POST",
      url: CONFIRM_ROUTE,
      headers: {
        "content-type": "application/x-www-form-urlencoded",
        cookie: `${nonceCookieFor("token-z")}=${nonce}`,
        origin: "null",
      },
      body: new URLSearchParams({ kind: "magic-link", token: "token-z", nonce }).toString(),
    });
    expect(await handleOneTimeLink(req, resp, trust)).toBe(false);
  });
});

describe("Better Auth's built-in reset redirect (ACA-2952 audit row 4)", () => {
  const reset = { ...trust, resetPage: () => "https://auth.test/reset-password" };
  it("answers one no-store redirect to the console page with the token in the fragment", async () => {
    const { req, resp, out } = fake({
      method: "GET",
      url: `/auth/reset-password/${TOKEN}?callbackURL=x`,
    });
    expect(await handleOneTimeLink(req, resp, reset)).toBe(true);
    expect(out.status).toBe(302);
    expect(out.headers.location).toBe(`https://auth.test/reset-password#token=${TOKEN}`);
    expect(out.headers["cache-control"]).toBe("no-store");
    expect(out.headers["referrer-policy"]).toBe("no-referrer");
  });
  it("the POST reset itself is left to Better Auth", async () => {
    const { req, resp } = fake({ method: "POST", url: "/auth/reset-password" });
    expect(await handleOneTimeLink(req, resp, reset)).toBe(false);
  });
});

describe("a sign-in link is confirmed only by the browser that asked for it (ACA-2233 item 1)", () => {
  const formConfirm = (kind: LinkKind, callbackURL = "https://console.test/home") =>
    fake({
      method: "POST",
      url: CONFIRM_ROUTE,
      headers: {
        "content-type": "application/x-www-form-urlencoded",
        cookie: `${nonceCookie}=${"q".repeat(32)}`,
        origin: "null",
        "accept-language": "ar",
      },
      body: new URLSearchParams({
        kind,
        token: TOKEN,
        callbackURL,
        nonce: "q".repeat(32),
      }).toString(),
    });
  const jsonConfirm = (kind: LinkKind) =>
    fake({
      method: "POST",
      url: CONFIRM_ROUTE,
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ kind, token: TOKEN }),
    });

  it("another browser's button (a scanner, a forwarded mail) gets a page and nothing is handed on", async () => {
    const { req, resp, out } = formConfirm("magic-link");
    const opts = { ...trust, links: links("other") };
    expect(await handleOneTimeLink(req, resp, opts)).toBe(true);
    expect(out.status).toBe(403);
    expect(out.headers["content-type"]).toContain("text/html");
    expect(out.headers["cache-control"]).toBe("no-store");
    expect(out.body).toContain('lang="ar" dir="rtl"');
    expect(out.body).not.toContain("<form");
    expect(out.body).not.toContain(TOKEN);
    expect(req.method).toBe("POST");
  });

  it("another browser's JSON confirm is refused in JSON", async () => {
    const { req, resp, out } = jsonConfirm("magic-link");
    expect(await handleOneTimeLink(req, resp, { ...trust, links: links("other") })).toBe(true);
    expect(out.status).toBe(403);
    expect(JSON.parse(out.body).code).toBe("permission_denied");
    expect(req.method).toBe("POST");
  });

  it("the asking browser, and a link no browser asked for (the app), go on to Better Auth", async () => {
    for (const browser of ["this", "unbound"] as const) {
      const form = formConfirm("magic-link");
      expect(
        await handleOneTimeLink(form.req, form.resp, { ...trust, links: links(browser) }),
      ).toBe(false);
      expect(form.req.method).toBe("GET");
      const app = jsonConfirm("magic-link");
      expect(await handleOneTimeLink(app.req, app.resp, { ...trust, links: links(browser) })).toBe(
        false,
      );
    }
  });

  it("the store is asked with the link's token and the request's cookies", async () => {
    const seen: [string, string | undefined][] = [];
    const { req, resp } = formConfirm("magic-link");
    await handleOneTimeLink(req, resp, {
      ...trust,
      links: { browserOf: async (t, c) => (seen.push([t, c]), "this"), isLive: async () => true },
    });
    expect(seen).toEqual([[TOKEN, `${nonceCookie}=${"q".repeat(32)}`]]);
  });

  it.each(["email-verification", "delete-user"] as const)(
    "%s is not a browser-bound link (its own rules hold it): never looked up",
    async (kind) => {
      const { req, resp } = formConfirm(kind);
      const opts = {
        ...trust,
        links: {
          browserOf: async (): Promise<LinkBrowser> => {
            throw new Error("not a magic link");
          },
          isLive: async () => false,
        },
      };
      expect(await handleOneTimeLink(req, resp, opts)).toBe(false);
      expect(req.method).toBe("GET");
    },
  );
});

describe("a spent magic link with no callbackURL is answered here (ACA-2233 item 6)", () => {
  it("JSON (the app) gets Better Auth's own INVALID_TOKEN, not a redirect to the API root", async () => {
    const { req, resp, out } = fake({
      method: "POST",
      url: CONFIRM_ROUTE,
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ kind: "magic-link", token: TOKEN }),
    });
    expect(await handleOneTimeLink(req, resp, { ...trust, links: links("unbound", false) })).toBe(
      true,
    );
    expect(out.status).toBe(400);
    expect(JSON.parse(out.body)).toMatchObject({ code: "INVALID_TOKEN" });
    expect(req.method).toBe("POST");
  });

  it("the browser form gets a page saying so", async () => {
    const nonce = "s".repeat(32);
    const { req, resp, out } = fake({
      method: "POST",
      url: CONFIRM_ROUTE,
      headers: {
        "content-type": "application/x-www-form-urlencoded",
        cookie: `${nonceCookie}=${nonce}`,
        origin: "null",
      },
      body: new URLSearchParams({
        kind: "magic-link",
        token: TOKEN,
        callbackURL: "",
        nonce,
      }).toString(),
    });
    expect(await handleOneTimeLink(req, resp, { ...trust, links: links("this", false) })).toBe(
      true,
    );
    expect(out.status).toBe(400);
    expect(out.headers["content-type"]).toContain("text/html");
    expect(out.body).not.toContain("<form");
  });

  it("with a callbackURL Better Auth answers it (its redirect carries the error to that page)", async () => {
    const { req, resp } = fake({
      method: "POST",
      url: CONFIRM_ROUTE,
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        kind: "magic-link",
        token: TOKEN,
        callbackURL: "https://console.test/x",
      }),
    });
    expect(await handleOneTimeLink(req, resp, { ...trust, links: links("unbound", false) })).toBe(
      false,
    );
  });
});
