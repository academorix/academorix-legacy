import type { IncomingMessage, ServerResponse } from "node:http";
import { describe, expect, it } from "vitest";
import { identity } from "~encore/clients";

import { testSlug } from "../../lib/testing";
import { getAuth } from "./better-auth";
import { db } from "./db";
import {
  CONFIRM_ROUTE,
  CONSUMING_GET_ROUTES,
  NONCE_COOKIE,
  handleOneTimeLink,
} from "./one-time-links";
import { queryFields, siteRefusal } from "./site-origin-guard";

/*
 * ACA-2199 against the REAL Better Auth: the emailed link (from the local dev outbox) is opened by GET any
 * number of times without effect, and only the confirm POST (form with the page's nonce, or JSON) consumes it:
 * once. Plus an inventory of every Better Auth GET route: a new plugin route fails here until someone says
 * whether it consumes anything.
 */

const CALLBACK = "http://localhost:3200/sign-up?verified=1";
const address = (label: string) => `${testSlug(label)}@example.test`;
const register = (email: string, password: string | null) =>
  identity.registerAccount({
    email,
    password,
    firstName: "Layla",
    lastName: "Haddad",
    locale: "en",
    callbackURL: CALLBACK,
  });
const verified = async (email: string) =>
  (
    await db.queryRow<{
      emailVerified: boolean;
    }>`SELECT "emailVerified" FROM "user" WHERE email = ${email}`
  )?.emailVerified ?? false;
const sessionsOf = async (email: string) =>
  Number(
    (
      await db.queryRow<{ n: string }>`
        SELECT COUNT(*)::text AS n FROM "session" s JOIN "user" u ON u.id = s."userId" WHERE u.email = ${email}`
    )?.n ?? "0",
  );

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
const trust = { isTrustedOrigin: () => false };

/**
 * The raw `/auth/*` handler's steps (api.ts): our guard, then the academy-website check on the request as the guard
 * left it, then Better Auth's own handler with the request's own headers (cookie, origin).
 */
async function throughApi(input: Parameters<typeof fake>[0]) {
  const { req, resp, out } = fake(input);
  const answered = await handleOneTimeLink(req, resp, trust);
  if (answered) return { answered, out, auth: null as Response | null, refused: null };
  const refused = siteRefusal(
    {
      origin: [req.headers.origin].flat()[0],
      cookie: req.headers.cookie,
      query: queryFields(req.url),
    },
    [],
  );
  if (refused) return { answered, out, auth: null as Response | null, refused };
  const headers = new Headers();
  for (const [k, v] of Object.entries(req.headers))
    if (typeof v === "string" && k !== "host") headers.set(k, v);
  const auth = await getAuth().handler(
    new Request(`http://api.test${req.url}`, { method: req.method, headers }),
  );
  return { answered, out, auth, refused };
}

const linkOf = async (email: string, kind: string) => {
  const { entry } = await identity.signupOutbox({ email });
  expect(entry?.kind).toBe(kind);
  return new URL(entry!.url);
};
const pathOf = (u: URL) => u.pathname + u.search;

const confirmForm = (kind: string, token: string, callbackURL: string, nonce: string) => ({
  method: "POST",
  url: CONFIRM_ROUTE,
  headers: {
    "content-type": "application/x-www-form-urlencoded",
    cookie: `${NONCE_COOKIE}=${nonce}`,
    origin: "http://api.test",
  },
  body: new URLSearchParams({ kind, token, callbackURL, nonce }).toString(),
});

describe("email verification link (GET /verify-email)", () => {
  it("GETs leave it unused; one form POST with the nonce consumes it; a second does not", async () => {
    const email = address("verify-form");
    await register(email, "correct horse battery staple");
    const link = await linkOf(email, "verify_email");
    const token = link.searchParams.get("token")!;
    const cb = link.searchParams.get("callbackURL")!;

    // A scanner and a preview: GET twice, HEAD once. Nothing changes.
    for (const method of ["GET", "GET", "HEAD"]) {
      const r = await throughApi({ method, url: pathOf(link) });
      expect(r.answered).toBe(true);
      expect(r.out.status).toBe(200);
      // The only cookie a GET sets is the page's nonce: never a session.
      expect(r.out.headers["set-cookie"]).toMatch(new RegExp(`^${NONCE_COOKIE}=`));
      expect(r.out.headers["set-cookie"]).not.toMatch(/session/i);
    }
    expect(await verified(email)).toBe(false);
    expect(await sessionsOf(email)).toBe(0);

    // The button (with the nonce the page set) verifies and signs in, once.
    const nonce = "z".repeat(32);
    const ok = await throughApi(confirmForm("email-verification", token, cb, nonce));
    expect(ok.answered).toBe(false);
    expect(ok.auth!.status).toBe(302);
    expect(await verified(email)).toBe(true);
    expect(await sessionsOf(email)).toBe(1);

    // The same link again: no second session.
    await throughApi(confirmForm("email-verification", token, cb, nonce));
    expect(await sessionsOf(email)).toBe(1);
  });

  it("a POST without the nonce, or from a cross-site form, consumes nothing", async () => {
    const email = address("verify-csrf");
    await register(email, "correct horse battery staple");
    const link = await linkOf(email, "verify_email");
    const token = link.searchParams.get("token")!;
    const noCookie = await throughApi({
      ...confirmForm("email-verification", token, CALLBACK, "n".repeat(32)),
      headers: { "content-type": "application/x-www-form-urlencoded" },
    });
    expect(noCookie.answered).toBe(true);
    expect(noCookie.out.status).toBe(403);
    const cross = await throughApi({
      ...confirmForm("email-verification", token, CALLBACK, "n".repeat(32)),
      headers: {
        "content-type": "application/x-www-form-urlencoded",
        origin: "https://evil.test",
        cookie: `${NONCE_COOKIE}=${"n".repeat(32)}`,
      },
    });
    expect(cross.out.status).toBe(403);
    expect(await verified(email)).toBe(false);
    expect(await sessionsOf(email)).toBe(0);
  });
});

describe("magic link (GET /magic-link/verify)", () => {
  it("GETs leave it unused; one JSON POST (the app) consumes it; a second does not", async () => {
    const email = address("magic-json");
    await register(email, null);
    const link = await linkOf(email, "magic_link");
    const token = link.searchParams.get("token")!;
    for (const method of ["GET", "GET", "HEAD"]) {
      const r = await throughApi({ method, url: pathOf(link) });
      expect(r.answered).toBe(true);
    }
    expect(await verified(email)).toBe(false);
    expect(await sessionsOf(email)).toBe(0);

    const json = {
      method: "POST",
      url: CONFIRM_ROUTE,
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ kind: "magic-link", token }),
    };
    const ok = await throughApi(json);
    expect(ok.answered).toBe(false);
    expect(ok.auth!.status).toBeLessThan(400);
    expect(await verified(email)).toBe(true);
    expect(await sessionsOf(email)).toBe(1);

    const again = await throughApi(json);
    expect(again.auth!.status).toBeGreaterThanOrEqual(300);
    expect(await sessionsOf(email)).toBe(1);
  });

  it("the browser form with the nonce signs in once too", async () => {
    const email = address("magic-form");
    await register(email, null);
    const link = await linkOf(email, "magic_link");
    const token = link.searchParams.get("token")!;
    const nonce = "m".repeat(32);
    const ok = await throughApi(
      confirmForm("magic-link", token, link.searchParams.get("callbackURL") ?? "", nonce),
    );
    expect(ok.answered).toBe(false);
    expect(await sessionsOf(email)).toBe(1);
    await throughApi(
      confirmForm("magic-link", token, link.searchParams.get("callbackURL") ?? "", nonce),
    );
    expect(await sessionsOf(email)).toBe(1);
  });

  it("a real browser's form (Origin: null under no-referrer, a stale session cookie) signs in once", async () => {
    const email = address("magic-opaque");
    await register(email, null);
    const link = await linkOf(email, "magic_link");
    const token = link.searchParams.get("token")!;
    const nonce = "o".repeat(32);
    const browser = {
      ...confirmForm("magic-link", token, link.searchParams.get("callbackURL") ?? "", nonce),
      headers: {
        "content-type": "application/x-www-form-urlencoded",
        cookie: `${NONCE_COOKIE}=${nonce}; better-auth.session_token=stale`,
        origin: "null",
      },
    };
    const ok = await throughApi(browser);
    expect(ok.answered).toBe(false);
    expect(ok.refused).toBeNull();
    expect(ok.auth!.status).toBeLessThan(400);
    expect(ok.auth!.headers.get("set-cookie") ?? "").toMatch(/session_token=/);
    expect(await sessionsOf(email)).toBe(1);
    await throughApi(browser);
    expect(await sessionsOf(email)).toBe(1);
  });

  it("the form's 302 goes to the callbackURL on another trusted origin, and the page's CSP allows it", async () => {
    // CTO read: browsers re-check CSP form-action on each redirect of a form submission. The confirm answers with
    // Better Auth's 302 to the console / auth host, so the page must not restrict form-action at all.
    const email = address("magic-redirect");
    await register(email, null);
    const link = await linkOf(email, "magic_link");
    const callbackURL = link.searchParams.get("callbackURL") ?? CALLBACK;
    expect(new URL(callbackURL).origin).not.toBe("http://api.test");

    const page = await throughApi({ method: "GET", url: pathOf(link) });
    const csp = page.out.headers["content-security-policy"] ?? "";
    expect(csp).toContain("default-src 'none'");
    expect(csp).not.toMatch(/form-action/i);
    const nonce = /name="nonce" value="([^"]+)"/.exec(page.out.body)![1]!;
    expect(page.out.headers["set-cookie"]).toContain(`${NONCE_COOKIE}=${nonce};`);

    // Press the button: the form exactly as the page wrote it.
    const field = (name: string) =>
      new RegExp(`name="${name}" value="([^"]*)"`).exec(page.out.body)![1]!.replace(/&#38;/g, "&");
    const ok = await throughApi({
      method: "POST",
      url: CONFIRM_ROUTE,
      headers: {
        "content-type": "application/x-www-form-urlencoded",
        cookie: `${NONCE_COOKIE}=${nonce}`,
        origin: "null",
      },
      body: new URLSearchParams({
        kind: field("kind"),
        token: field("token"),
        callbackURL: field("callbackURL"),
        nonce: field("nonce"),
      }).toString(),
    });
    expect(ok.answered).toBe(false);
    expect(ok.auth!.status).toBe(302);
    // Follow it: the browser lands on the callbackURL (another trusted origin), signed in.
    const location = new URL(ok.auth!.headers.get("location")!, "http://api.test");
    expect(location.origin).toBe(new URL(callbackURL).origin);
    expect(location.pathname).toBe(new URL(callbackURL).pathname);
    expect(ok.auth!.headers.get("set-cookie") ?? "").toMatch(/session_token=/);
    expect(await sessionsOf(email)).toBe(1);
  });

  it("the old GET straight to Better Auth would have signed in: the guard is what stops it", async () => {
    // Control: the same link handed to Better Auth by GET (what the raw handler did before) DOES consume it.
    const email = address("magic-control");
    await register(email, null);
    const link = await linkOf(email, "magic_link");
    const direct = await getAuth().handler(new Request(`http://api.test${pathOf(link)}`));
    expect(direct.status).toBeLessThan(400);
    expect(await sessionsOf(email)).toBe(1);
  });
});

/**
 * Every Better Auth route that answers GET, classified. CONSUMING = guarded by one-time-links.ts. READ = only
 * reads, redirects or serves a document. OAUTH = a protocol callback bound to a state the browser started.
 * A route not listed fails the test: say which kind it is (and guard it when it consumes anything).
 */
const GET_ROUTES: Record<string, "CONSUMING" | "READ" | "OAUTH"> = {
  "/magic-link/verify": "CONSUMING",
  "/verify-email": "CONSUMING",
  "/delete-user/callback": "CONSUMING",
  "/reset-password/:token": "READ", // redirects with the token; the reset itself is the POST /reset-password
  "/get-session": "READ",
  "/list-sessions": "READ",
  "/list-accounts": "READ",
  "/account-info": "READ",
  "/ok": "READ",
  "/jwks": "READ",
  "/token": "READ", // mints a JWT for the CURRENT session; consumes nothing
  "/passkey/generate-authenticate-options": "READ",
  "/passkey/generate-register-options": "READ",
  "/passkey/list-user-passkeys": "READ",
  "/error": "READ",
  "/callback/:id": "OAUTH",
  "/oauth2/callback/:providerId": "OAUTH",
};

describe("inventory of Better Auth GET routes", () => {
  type Endpoint = { path?: string; options?: { method?: string | string[] } };
  const endpoints = Object.values(getAuth().api as unknown as Record<string, Endpoint>);
  const gets = endpoints
    .filter((e) => [e.options?.method].flat().some((m) => m === "GET" || m === "*"))
    .map((e) => e.path ?? "?");

  it("finds the routes (the inventory is not empty)", () => {
    expect(gets).toContain("/magic-link/verify");
    expect(gets).toContain("/verify-email");
    expect(gets).toContain("/get-session");
  });

  it("every GET route is classified", () => {
    const unknown = [...new Set(gets)].filter((p) => !(p in GET_ROUTES));
    expect(unknown).toEqual([]);
  });

  it("exactly the routes classified CONSUMING are guarded, each by name", () => {
    const consuming = Object.entries(GET_ROUTES)
      .filter(([, k]) => k === "CONSUMING")
      .map(([p]) => p)
      .sort();
    expect(consuming).toEqual(Object.keys(CONSUMING_GET_ROUTES).sort());
  });
});
