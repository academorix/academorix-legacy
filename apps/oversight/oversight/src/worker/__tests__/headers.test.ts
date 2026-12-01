import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";

import {
  assetCachePolicy,
  buildCsp,
  cspFor,
  DEFAULT_TILE_ORIGINS,
  httpsOrigin,
  isRegisterPage,
  originList,
  robotsFor,
  referrerPolicyFor,
  robotsTxt,
  secured,
  type HostPolicy,
} from "../headers.ts";
import { clearHostPolicyCache, POLICY_TTL_MS, resolveHostPolicy } from "../hosts.ts";
import worker, { type Env } from "../index.ts";

const API = "https://api.example.test";
const REGISTER_HOST = "register.nysa.example";
const registerHost: HostPolicy = { surface: "register", indexing: true };

describe("the content security policy", () => {
  it("lets the error reporter's DSN host in connect-src only when one is set, and never in img-src", () => {
    assert.ok(!cspFor({}).includes("ingest"));
    const csp = cspFor({ ERROR_REPORTER_ORIGIN: "https://o42.ingest.de.sentry.io/some/path" });
    assert.match(csp, /connect-src 'self' [^;]*https:\/\/o42\.ingest\.de\.sentry\.io;/);
    assert.ok(!/img-src [^;]*ingest/.test(csp));
    assert.ok(
      !cspFor({ ERROR_REPORTER_ORIGIN: "http://o42.ingest.example.test" }).includes("ingest"),
    );
  });

  it("is built from the bindings: tile origins, and the object store only when one is set", () => {
    assert.match(cspFor({}), /connect-src 'self' https:\/\/basemaps\.cartocdn\.com/);
    assert.ok(!cspFor({}).includes("objectstore"));
    const csp = cspFor({
      MAP_TILE_ORIGINS: "https://tiles.example.test, https://glyphs.example.test",
      OBJECT_STORE_ORIGIN: "https://files.objectstore.example.test/bucket",
    });
    assert.match(
      csp,
      /connect-src 'self' https:\/\/tiles\.example\.test https:\/\/glyphs\.example\.test https:\/\/files\.objectstore\.example\.test;/,
    );
    assert.match(
      csp,
      /img-src 'self' data: blob: https:\/\/tiles\.example\.test https:\/\/glyphs\.example\.test https:\/\/files\.objectstore\.example\.test;/,
    );
    assert.ok(!csp.includes("basemaps.cartocdn.com"), "the default list is replaced, not added to");
  });

  it("drops anything that is not an https origin, and a wildcard is never one", () => {
    assert.equal(httpsOrigin("http://tiles.example.test"), null);
    assert.equal(httpsOrigin("https://*.example.test"), null);
    assert.equal(httpsOrigin("javascript:alert(1)"), null);
    assert.equal(httpsOrigin("https://tiles.example.test/a/b?x=1"), "https://tiles.example.test");
    assert.deepEqual(originList("https://a.test https://a.test,http://b.test nonsense"), [
      "https://a.test",
    ]);
    // A binding that holds nothing usable falls back to the default list, not to an open policy.
    assert.deepEqual(
      cspFor({ MAP_TILE_ORIGINS: "http://insecure.test", OBJECT_STORE_ORIGIN: "http://x.test" }),
      cspFor({}),
    );
  });

  it("allows no inline script, no eval, no framing, no plugin and no other form target", () => {
    const csp = buildCsp({ tileOrigins: DEFAULT_TILE_ORIGINS, objectStoreOrigin: null });
    for (const part of [
      "default-src 'self'",
      "script-src 'self';",
      "font-src 'self'",
      "object-src 'none'",
      "base-uri 'self'",
      "form-action 'self'",
      "frame-ancestors 'none'",
    ])
      assert.ok(csp.includes(part), part);
    assert.ok(!/unsafe-eval|unsafe-inline.*script-src|\*/.test(csp));
  });
});

describe("who may be listed by a search engine", () => {
  it("only a register page of a register host whose authority chose it", () => {
    assert.equal(
      robotsFor({ environment: "production", pathname: "/register", host: registerHost }),
      "index",
    );
    assert.equal(
      robotsFor({
        environment: "production",
        pathname: "/register/elite-sports",
        host: registerHost,
      }),
      "index",
    );
  });

  it("never the officials' host, the portal, an unresolved host, or another page of the register's host", () => {
    for (const surface of ["officials", "portal", null] as const)
      assert.equal(
        robotsFor({
          environment: "production",
          pathname: "/register",
          host: { surface, indexing: true },
        }),
        "noindex",
        String(surface),
      );
    assert.equal(
      robotsFor({ environment: "production", pathname: "/register", host: null }),
      "noindex",
    );
    assert.equal(
      robotsFor({ environment: "production", pathname: "/", host: registerHost }),
      "noindex",
    );
    assert.equal(
      robotsFor({ environment: "production", pathname: "/registers", host: registerHost }),
      "noindex",
    );
    assert.equal(
      robotsFor({
        environment: "production",
        pathname: "/register",
        host: { surface: "register", indexing: false },
      }),
      "noindex",
    );
  });

  it("never the handshake's public page, even on a register host that allows indexing", () => {
    assert.equal(
      robotsFor({ environment: "production", pathname: "/confirm-visit", host: registerHost }),
      "noindex",
    );
  });

  it("never the demo address, whatever its register says", () => {
    assert.equal(
      robotsFor({ environment: "demo", pathname: "/register", host: registerHost }),
      "noindex",
    );
  });

  it("knows a register page by its path", () => {
    assert.equal(isRegisterPage("/register"), true);
    assert.equal(isRegisterPage("/register/x"), true);
    assert.equal(isRegisterPage("/registered"), false);
    assert.equal(isRegisterPage("/academies"), false);
  });

  it("writes robots.txt for the same decision", () => {
    assert.equal(robotsTxt(false), "User-agent: *\nDisallow: /\n");
    const open = robotsTxt(true);
    assert.match(open, /^Disallow: \/$/m);
    assert.match(open, /^Allow: \/register$/m);
    assert.match(open, /^Allow: \/assets\/$/m);
  });
});

describe("headers on every response", () => {
  it("noindex unless the page is indexable, and the build id only when it is a plain id", () => {
    const base = () => new Response("x", { headers: { "X-Robots-Tag": "noindex, nofollow" } });
    assert.equal(secured(base()).headers.get("X-Robots-Tag"), "noindex, nofollow");
    assert.equal(secured(base(), { robots: "index" }).headers.get("X-Robots-Tag"), null);
    assert.equal(
      secured(base(), { buildId: "3f9a1c2b7d4e" }).headers.get("X-Oversight-Build"),
      "3f9a1c2b7d4e",
    );
    assert.equal(
      secured(base(), { buildId: "a b\r\nSet-Cookie: x" }).headers.get("X-Oversight-Build"),
      null,
    );
    assert.equal(secured(base()).headers.get("X-Oversight-Build"), null);
  });

  it("caches hashed files for ever and the page, the build id and the API never", () => {
    assert.equal(
      assetCachePolicy("/assets/a-1.js", "text/javascript").cacheControl,
      "public, max-age=31536000, immutable",
    );
    assert.equal(assetCachePolicy("/", "text/html").cacheControl, "no-store");
    assert.equal(assetCachePolicy("/academies/x", "text/html").cacheControl, "no-store");
    assert.equal(assetCachePolicy("/build.json", "application/json").cacheControl, "no-store");
    assert.equal(
      assetCachePolicy("/fonts/x.woff2", "font/woff2").cacheControl,
      "public, max-age=86400",
    );
    assert.deepEqual(assetCachePolicy("/assets/gone.js", "text/html"), {
      cacheControl: "no-store",
      notFound: true,
    });
    assert.deepEqual(assetCachePolicy("/build.json", "text/html"), {
      cacheControl: "no-store",
      notFound: true,
    });
  });
});

describe("a host's indexing choice", () => {
  beforeEach(() => clearHostPolicyCache());
  const answer = (body: unknown) => (async () => Response.json(body)) as unknown as typeof fetch;

  it("reads the surface and an explicit yes, and keeps the answer for five minutes", async () => {
    let calls = 0;
    const f = (async () => {
      calls += 1;
      return Response.json({
        outcome: "found",
        realm: { kind: "authority", surface: "register" },
        indexing: true,
      });
    }) as unknown as typeof fetch;
    assert.deepEqual(await resolveHostPolicy(REGISTER_HOST, API, f, 0), registerHost);
    await resolveHostPolicy(REGISTER_HOST, API, f, POLICY_TTL_MS - 1);
    assert.equal(calls, 1);
    await resolveHostPolicy(REGISTER_HOST, API, f, POLICY_TTL_MS + 1);
    assert.equal(calls, 2);
  });

  it("is no choice when the answer is missing, a failure, another realm, or only a truthy word", async () => {
    assert.equal(
      (
        await resolveHostPolicy(
          "a.example",
          API,
          answer({
            outcome: "found",
            realm: { kind: "authority", surface: "register" },
            indexing: "yes",
          }),
        )
      )?.indexing,
      false,
    );
    clearHostPolicyCache();
    assert.equal(
      await resolveHostPolicy("a.example", API, answer({ outcome: "unknown_host", realm: null })),
      null,
    );
    clearHostPolicyCache();
    assert.equal(
      await resolveHostPolicy(
        "a.example",
        API,
        answer({ outcome: "found", realm: { kind: "platform" }, indexing: true }),
      ),
      null,
    );
    clearHostPolicyCache();
    const down = (async () => {
      throw new Error("down");
    }) as unknown as typeof fetch;
    assert.equal(await resolveHostPolicy("a.example", API, down), null);
  });
});

describe("the Worker's own answers for search engines", () => {
  const env: Env = {
    ASSETS: {
      fetch: async () =>
        new Response("<!doctype html>", { headers: { "content-type": "text/html" } }),
    },
    API_ORIGIN: API,
    AUTH_ORIGIN: "https://auth.example.test",
    BUILD_ID: "3f9a1c2b7d4e",
    ENVIRONMENT: "production",
  };
  beforeEach(() => clearHostPolicyCache());
  const realFetch = globalThis.fetch;
  const asks = (body: unknown) => {
    globalThis.fetch = (async () => Response.json(body)) as unknown as typeof fetch;
  };
  const restore = () => {
    globalThis.fetch = realFetch;
  };

  it("sends the build id and noindex with every page, and refuses all robots on an officials' host", async () => {
    asks({ outcome: "found", realm: { kind: "authority", surface: "officials" }, indexing: true });
    try {
      const page = await worker.fetch(new Request("https://oversight.nysa.example/academies"), env);
      assert.equal(page.headers.get("X-Oversight-Build"), "3f9a1c2b7d4e");
      assert.equal(page.headers.get("X-Robots-Tag"), "noindex, nofollow");
      assert.equal(page.headers.get("Cache-Control"), "no-store");
      const robots = await worker.fetch(
        new Request("https://oversight.nysa.example/robots.txt"),
        env,
      );
      assert.equal(await robots.text(), "User-agent: *\nDisallow: /\n");
    } finally {
      restore();
    }
  });

  it("lets the register's pages be listed on a register host that chose it, and nothing else of it", async () => {
    asks({ outcome: "found", realm: { kind: "authority", surface: "register" }, indexing: true });
    try {
      const page = await worker.fetch(new Request(`https://${REGISTER_HOST}/register/elite`), env);
      assert.equal(page.headers.get("X-Robots-Tag"), null);
      const home = await worker.fetch(new Request(`https://${REGISTER_HOST}/portal`), env);
      assert.equal(home.headers.get("X-Robots-Tag"), "noindex, nofollow");
      const robots = await worker.fetch(new Request(`https://${REGISTER_HOST}/robots.txt`), env);
      assert.match(await robots.text(), /^Allow: \/register$/m);
    } finally {
      restore();
    }
  });

  it("never lists the demo address and never asks the API about it", async () => {
    let asked = 0;
    globalThis.fetch = (async () => {
      asked += 1;
      return Response.json({
        outcome: "found",
        realm: { kind: "authority", surface: "register" },
        indexing: true,
      });
    }) as unknown as typeof fetch;
    try {
      const page = await worker.fetch(new Request(`https://${REGISTER_HOST}/register`), {
        ...env,
        ENVIRONMENT: "demo",
      });
      assert.equal(page.headers.get("X-Robots-Tag"), "noindex, nofollow");
      assert.equal(asked, 0);
    } finally {
      restore();
    }
  });
});

describe("the referrer policy of a page that carries a token", () => {
  it("is no-referrer for /confirm-visit, with or without a trailing slash", () => {
    assert.equal(referrerPolicyFor("/confirm-visit"), "no-referrer");
    assert.equal(referrerPolicyFor("/confirm-visit/"), "no-referrer");
  });

  it("is the default policy for every other page", () => {
    for (const path of ["/", "/register", "/requests/123", "/confirm-visits", "/confirm-visit/x"])
      assert.equal(referrerPolicyFor(path), "strict-origin-when-cross-origin", path);
  });

  it("is set on the response of the page, and left alone when no path is given", () => {
    const page = secured(new Response("x"), { pathname: "/confirm-visit" });
    assert.equal(page.headers.get("Referrer-Policy"), "no-referrer");
    const other = secured(new Response("x"), { pathname: "/requests/1" });
    assert.equal(other.headers.get("Referrer-Policy"), "strict-origin-when-cross-origin");
    assert.equal(
      secured(new Response("x")).headers.get("Referrer-Policy"),
      "strict-origin-when-cross-origin",
    );
  });
});
