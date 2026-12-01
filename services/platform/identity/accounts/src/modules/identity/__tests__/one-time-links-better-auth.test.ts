import {
  createServer,
  request,
  type IncomingHttpHeaders,
  type IncomingMessage,
  type Server,
  type ServerResponse,
} from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { accounts as identity } from "~encore/clients";

import { testSlug } from "#lib/testing";
import { betterAuth } from "../actions/api.action";
import { getAuth } from "../services/better-auth.service";
import { db } from "../../../infra/database";
import {
  isMagicLinkLive,
  linkBrowserCookieName,
  magicLinkIdentifier,
} from "../services/one-time-link-browser.service";
import {
  CONFIRM_ROUTE,
  CONSUMING_GET_ROUTES,
  nonceCookieFor,
} from "../functions/one-time-links.function";

/*
 * ACA-2199 against the REAL Better Auth: the emailed link (from the local dev outbox) is opened by GET any
 * number of times without effect, and only the confirm POST (form with the page's nonce, or JSON) consumes it:
 * once. Plus an inventory of every Better Auth GET route: a new plugin route fails here until someone says
 * whether it consumes anything.
 *
 * ACA-2233 item 4: every request goes through the REAL raw handler (`betterAuth` in api.ts, the `api.raw` export),
 * served by a plain Node HTTP server, so the guard, the support-access and academy-website checks, the client-IP
 * stamp and Better Auth's node handler run exactly as deployed, on a real Node request. Item 1: a sign-in link a
 * browser asked for is confirmed only by that browser.
 */

const CALLBACK = "http://localhost:3200/sign-up?verified=1";
/** The console, as the browser that asks for a sign-in link. */
const WEB = "http://localhost:3200";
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

/** The `/auth/*path` raw endpoint, served as Encore serves it: every request is handed to the handler. */
let server: Server;
let host = "";
beforeAll(async () => {
  server = createServer((req: IncomingMessage, res: ServerResponse) => {
    Promise.resolve(betterAuth(req, res) as unknown).catch(() => {
      if (!res.headersSent) res.writeHead(500);
      res.end();
    });
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  host = `127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => new Promise<void>((done) => server.close(() => done())));

interface Answer {
  status: number;
  headers: IncomingHttpHeaders;
  body: string;
}

/** One HTTP request to the raw handler (redirects are not followed: the answer is the handler's own). */
function throughApi(input: {
  method: string;
  url: string;
  headers?: Record<string, string>;
  body?: string;
}): Promise<Answer> {
  return new Promise((resolve, reject) => {
    const [hostname, port] = host.split(":");
    const r = request(
      {
        hostname,
        port: Number(port),
        method: input.method,
        path: input.url,
        headers: {
          ...(input.body ? { "content-length": String(Buffer.byteLength(input.body)) } : {}),
          ...input.headers,
        },
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on("data", (c: Buffer) => chunks.push(c));
        res.on("end", () =>
          resolve({
            status: res.statusCode ?? 0,
            headers: res.headers,
            body: Buffer.concat(chunks).toString("utf8"),
          }),
        );
      },
    );
    r.on("error", reject);
    if (input.body) r.write(input.body);
    r.end();
  });
}
const setCookies = (a: Answer): string[] => [a.headers["set-cookie"] ?? []].flat();
/** The value a `Set-Cookie` gives the named cookie, or null. */
const cookieValue = (a: Answer, name: string): string | null => {
  const line = setCookies(a).find((c) => c.startsWith(`${name}=`));
  return line ? line.split(";")[0]!.slice(name.length + 1) : null;
};

const linkOf = async (email: string, kind: string) => {
  const { entry } = await identity.signupOutbox({ email });
  expect(entry?.kind).toBe(kind);
  return new URL(entry!.url);
};
const pathOf = (u: URL) => u.pathname + u.search;

/** The page's form, pressed in a browser that holds the page's nonce (plus any other cookies it has). */
const confirmForm = (
  kind: string,
  token: string,
  callbackURL: string,
  nonce: string,
  more: { cookie?: string; origin?: string } = {},
) => ({
  method: "POST",
  url: CONFIRM_ROUTE,
  headers: {
    "content-type": "application/x-www-form-urlencoded",
    cookie: [`${nonceCookieFor(token)}=${nonce}`, ...(more.cookie ? [more.cookie] : [])].join("; "),
    origin: more.origin ?? `http://${host}`,
  },
  body: new URLSearchParams({ kind, token, callbackURL, nonce }).toString(),
});

/** A browser asks for a sign-in link (as the console does), carrying `cookie` if it has one. */
const askForLink = (email: string, cookie?: string) =>
  throughApi({
    method: "POST",
    url: "/auth/sign-in/magic-link",
    headers: {
      "content-type": "application/json",
      origin: WEB,
      ...(cookie ? { cookie } : {}),
    },
    body: JSON.stringify({ email, callbackURL: CALLBACK }),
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
      expect(r.status).toBe(200);
      // The only cookie a GET sets is this link's nonce: never a session.
      expect(setCookies(r)).toHaveLength(1);
      expect(setCookies(r)[0]).toMatch(new RegExp(`^${nonceCookieFor(token)}=`));
      expect(setCookies(r)[0]).not.toMatch(/session/i);
    }
    expect(await verified(email)).toBe(false);
    expect(await sessionsOf(email)).toBe(0);

    // The button (with the nonce the page set) verifies and signs in, once.
    const nonce = "z".repeat(32);
    const ok = await throughApi(confirmForm("email-verification", token, cb, nonce));
    expect(ok.status).toBe(302);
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
    expect(noCookie.status).toBe(403);
    const cross = await throughApi({
      ...confirmForm("email-verification", token, CALLBACK, "n".repeat(32)),
      headers: {
        "content-type": "application/x-www-form-urlencoded",
        origin: "https://evil.test",
        cookie: `${nonceCookieFor(token)}=${"n".repeat(32)}`,
      },
    });
    expect(cross.status).toBe(403);
    expect(await verified(email)).toBe(false);
    expect(await sessionsOf(email)).toBe(0);
  });
});

describe("magic link (GET /magic-link/verify)", () => {
  it("GETs leave it unused; one JSON POST (the app) consumes it; a second gets INVALID_TOKEN, not the API root", async () => {
    const email = address("magic-json");
    await register(email, null);
    const link = await linkOf(email, "magic_link");
    const token = link.searchParams.get("token")!;
    for (const method of ["GET", "GET", "HEAD"]) {
      const r = await throughApi({ method, url: pathOf(link) });
      expect(r.status).toBe(200);
    }
    expect(await verified(email)).toBe(false);
    expect(await sessionsOf(email)).toBe(0);
    // F-13 (ACA-2216): Better Auth stores only the token's hash; the guard's liveness check reads that row.
    expect(await isMagicLinkLive(token)).toBe(true);
    const plain = await db.queryRow<{ one: number }>`
      SELECT 1 AS one FROM "verification" WHERE identifier = ${`magic-link:${token}`}`;
    expect(plain).toBeNull();
    expect(magicLinkIdentifier(token)).not.toContain(token);

    const json = {
      method: "POST",
      url: CONFIRM_ROUTE,
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ kind: "magic-link", token }),
    };
    const ok = await throughApi(json);
    expect(ok.status).toBeLessThan(400);
    expect(await verified(email)).toBe(true);
    expect(await sessionsOf(email)).toBe(1);
    expect(await isMagicLinkLive(token)).toBe(false);

    // ACA-2233 item 6: spent, no callbackURL: Better Auth would redirect to the API root; the guard answers.
    const again = await throughApi(json);
    expect(again.status).toBe(400);
    expect(again.headers.location).toBeUndefined();
    expect(JSON.parse(again.body)).toMatchObject({ code: "INVALID_TOKEN" });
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
    expect(ok.status).toBeLessThan(400);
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
    const browser = confirmForm(
      "magic-link",
      token,
      link.searchParams.get("callbackURL") ?? "",
      nonce,
      { cookie: "better-auth.session_token=stale", origin: "null" },
    );
    const ok = await throughApi(browser);
    expect(ok.status).toBeLessThan(400);
    expect(setCookies(ok).join("\n")).toMatch(/session_token=/);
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
    expect(new URL(callbackURL).host).not.toBe(host);

    const page = await throughApi({ method: "GET", url: pathOf(link) });
    const csp = String(page.headers["content-security-policy"] ?? "");
    expect(csp).toContain("default-src 'none'");
    expect(csp).not.toMatch(/form-action/i);
    const nonce = /name="nonce" value="([^"]+)"/.exec(page.body)![1]!;
    const token = link.searchParams.get("token")!;
    expect(cookieValue(page, nonceCookieFor(token))).toBe(nonce);

    // Press the button: the form exactly as the page wrote it.
    const field = (name: string) =>
      new RegExp(`name="${name}" value="([^"]*)"`).exec(page.body)![1]!.replace(/&#38;/g, "&");
    const ok = await throughApi({
      method: "POST",
      url: CONFIRM_ROUTE,
      headers: {
        "content-type": "application/x-www-form-urlencoded",
        cookie: `${nonceCookieFor(token)}=${nonce}`,
        origin: "null",
      },
      body: new URLSearchParams({
        kind: field("kind"),
        token: field("token"),
        callbackURL: field("callbackURL"),
        nonce: field("nonce"),
      }).toString(),
    });
    expect(ok.status).toBe(302);
    // Follow it: the browser lands on the callbackURL (another trusted origin), signed in.
    const location = new URL(String(ok.headers.location), `http://${host}`);
    expect(location.origin).toBe(new URL(callbackURL).origin);
    expect(location.pathname).toBe(new URL(callbackURL).pathname);
    expect(setCookies(ok).join("\n")).toMatch(/session_token=/);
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

describe("a sign-in link works only in the browser that asked for it (ACA-2233 item 1)", () => {
  it("another browser's button consumes nothing; the asking browser's signs in", async () => {
    const email = address("bound-link");
    await register(email, null);
    const asked = await askForLink(email);
    expect(asked.status).toBe(200);
    const value = cookieValue(asked, linkBrowserCookieName());
    expect(value).toMatch(/^[A-Za-z0-9_-]{43}$/);
    const link = await linkOf(email, "magic_link");
    const token = link.searchParams.get("token")!;
    const cb = link.searchParams.get("callbackURL") ?? "";
    const nonce = "b".repeat(32);

    // A scanner (or a forwarded mail) loads the page and presses the button: no browser cookie, or another one.
    for (const other of [
      undefined,
      `${linkBrowserCookieName()}=${"x".repeat(43)}`,
      `academorix-link-browser-production=${value}`,
    ]) {
      const r = await throughApi(confirmForm("magic-link", token, cb, nonce, { cookie: other }));
      expect(r.status).toBe(403);
      expect(String(r.headers["content-type"])).toContain("text/html");
      expect(r.body).not.toContain("<form");
      expect(setCookies(r).join("\n")).not.toMatch(/session_token=/);
    }
    // The app's JSON path can't skip it either.
    const json = await throughApi({
      method: "POST",
      url: CONFIRM_ROUTE,
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ kind: "magic-link", token }),
    });
    expect(json.status).toBe(403);
    expect(await sessionsOf(email)).toBe(0);
    expect(await isMagicLinkLive(token)).toBe(true);

    // The browser that asked presses the same button: signed in, once.
    const own = `${linkBrowserCookieName()}=${value}`;
    const ok = await throughApi(confirmForm("magic-link", token, cb, nonce, { cookie: own }));
    expect(ok.status).toBe(302);
    expect(await sessionsOf(email)).toBe(1);
  });

  it("a browser keeps one value, so asking again never breaks the first link", async () => {
    const email = address("bound-twice");
    await register(email, null);
    const first = await askForLink(email);
    const value = cookieValue(first, linkBrowserCookieName())!;
    const linkA = await linkOf(email, "magic_link");
    const own = `${linkBrowserCookieName()}=${value}`;
    const second = await askForLink(email, own);
    expect(cookieValue(second, linkBrowserCookieName())).toBe(value);
    const linkB = await linkOf(email, "magic_link");
    expect(linkB.searchParams.get("token")).not.toBe(linkA.searchParams.get("token"));

    const tokenA = linkA.searchParams.get("token")!;
    const ok = await throughApi(
      confirmForm(
        "magic-link",
        tokenA,
        linkA.searchParams.get("callbackURL") ?? "",
        "c".repeat(32),
        {
          cookie: own,
        },
      ),
    );
    expect(ok.status).toBe(302);
    expect(await sessionsOf(email)).toBe(1);
  });

  it("every address gets the same cookie, known or not (the answer says nothing about accounts)", async () => {
    const known = address("bound-known");
    await register(known, null);
    const a = await askForLink(known);
    const b = await askForLink(address("bound-nobody"));
    const shape = (r: Answer) =>
      setCookies(r)
        .filter((c) => c.startsWith(`${linkBrowserCookieName()}=`))
        .map((c) => c.replace(/=[^;]*/, "=<value>"));
    expect(shape(a)).toHaveLength(1);
    expect(shape(a)).toEqual(shape(b));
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
  type Endpoint = {
    path?: string;
    options?: { method?: string | string[]; metadata?: { SERVER_ONLY?: boolean } };
  };
  const endpoints = Object.values(getAuth().api as unknown as Record<string, Endpoint>);
  // A server-only endpoint with no path (`createAuthEndpoint.serverOnly`, e.g. the emailOTP plugin's
  // `getVerificationOTP`, ACA-1259) is never mounted on the router: only server code can call it, so
  // it is no GET route. Any other endpoint without a path still shows as "?" and fails below.
  const gets = endpoints
    .filter((e) => [e.options?.method].flat().some((m) => m === "GET" || m === "*"))
    .filter((e) => e.path !== undefined || e.options?.metadata?.SERVER_ONLY !== true)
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
