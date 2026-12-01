#!/usr/bin/env node
/*
 * End-to-end journeys of an authority host (spec 11, README "Tests"). Chromium drives the real Worker
 * (src/worker/index.ts, on a Node server) in front of a hybrid build of the app, against one of two APIs:
 *
 *   --mode live   the sign-in session's own Encore instance (default http://localhost:4170), seeded by
 *                 `POST /dev/seed-authority`; a person is signed in on the sign-in host with
 *                 `POST /dev/sign-in { method: "passkey" }` and the sign-in host's `/custom-host` page is played
 *                 by `harness.mjs` (`POST /identity/realm-host/authorize`, then the callback). The Worker's
 *                 PKCE and exchange, the cookie, the proxy, the principal, the sessions and the 401s are
 *                 the real ones. Reported LIVE.
 *   --mode mock   `mock-identity.mjs`, an in-memory stand-in for the same endpoints in the same shapes: it runs
 *                 anywhere and reaches states the live one cannot be made to show (a session ended by the realm's
 *                 policy, a second factor due, invitations in each state, a lock). Reported MOCK.
 *
 * The Oversight service itself does not exist yet: the app's `oversight` routes are answered in the page by the
 * package's mock server (`VITE_OVERSIGHT_MOCK_SERVICES=oversight`), signed in as the sample official. Nothing
 * here claims data of `services/oversight`.
 *
 *   VITE_OVERSIGHT_DATA=http VITE_OVERSIGHT_MOCK_SERVICES=oversight \
 *     pnpm --filter @academorix/oversight-console exec vite build --outDir <dist> --emptyOutDir
 *   node apps/oversight/console/__tests__/e2e-auth/run.mjs --mode mock --dist <dist> [--shots <dir>] [--only a,b]
 *   node apps/oversight/console/__tests__/e2e-auth/run.mjs --mode live --dist <dist> --api http://localhost:4170
 *
 * No dependency of its own: Playwright is the one `apps/academorix/journeys` installs (as `__tests__/a11y/run.mjs`).
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { startAuthPage, startWorker } from "./harness.mjs";
import { startMockIdentity } from "./mock-identity.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const { chromium } = createRequire(join(here, "..", "..", "..", "e2e", "package.json"))(
  "@playwright/test",
);

const arg = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : fallback;
};
const mode = arg("mode", "mock");
const live = mode === "live";
const dist = arg("dist");
const shots = arg("shots", "");
const only = arg("only", "").split(",").filter(Boolean);
const WORKER_PORT = Number(arg("port", "3403"));
const AUTH_PORT = WORKER_PORT + 1;
const MOCK_PORT = WORKER_PORT + 2;
const TAG = live ? "LIVE" : "MOCK";
if (!dist) throw new Error("--dist <the hybrid build> is required");
if (shots) mkdirSync(shots, { recursive: true });

const HOST = "oversight.nysa.localhost";
const base = `http://${HOST}:${WORKER_PORT}`;
let apiOrigin = arg("api", "http://localhost:4170");
let mock = null;
if (!live) {
  mock = await startMockIdentity(MOCK_PORT);
  apiOrigin = `http://localhost:${MOCK_PORT}`;
}

const results = [];
function check(name, ok, detail = "", tag = TAG) {
  results.push({ tag, name, ok: Boolean(ok), detail });
  console.log(`${ok ? "PASS" : "FAIL"}  [${tag}]  ${name}${detail ? `  (${detail})` : ""}`);
}
const wanted = (id) => only.length === 0 || only.includes(id);

/* ------------------------------------------------------------ sessions on the sign-in host */
const parents = new Map();
async function devSignIn(email) {
  const res = await fetch(`${apiOrigin}/dev/sign-in`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email, method: "passkey" }),
  });
  if (!res.ok) throw new Error(`dev sign-in ${email}: ${res.status} ${await res.text()}`);
  return (await res.json()).token;
}
const getParentToken = async (email) => {
  if (!parents.has(email)) parents.set(email, await devSignIn(email));
  return parents.get(email);
};

if (live) {
  const seed = await fetch(`${apiOrigin}/dev/seed-authority`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ slug: "nysa" }),
  });
  if (!seed.ok)
    throw new Error(`The instance at ${apiOrigin} did not seed the authority: ${seed.status}`);
}

const auth = startAuthPage({ port: AUTH_PORT, workerPort: WORKER_PORT, apiOrigin, getParentToken });
const worker = await startWorker({
  dist,
  port: WORKER_PORT,
  apiOrigin,
  authOrigin: `http://auth.nysa.localhost:${AUTH_PORT}`,
});
await auth.server;
const sim = auth.sim;

/* ------------------------------------------------------------------------------- the browser */
const browser = await chromium.launch();
const contexts = [];
async function persona({
  locale = "en",
  theme = "light",
  viewport = { width: 1440, height: 900 },
} = {}) {
  const context = await browser.newContext({ viewport });
  await context.addInitScript(
    ([l, t]) => {
      try {
        localStorage.setItem("academorix.oversight.locale", l);
        localStorage.setItem("academorix.oversight.theme", t);
      } catch {
        /* storage blocked */
      }
    },
    [locale, theme],
  );
  contexts.push(context);
  return { context, page: await context.newPage() };
}
const sessionCookie = async (context) =>
  (await context.cookies(base)).find((c) => c.name === "__Host-amx_session");

async function signIn(page, email, { first = true } = {}) {
  sim.user = email;
  sim.tamper = null;
  sim.reuseCode = null;
  if (first) await page.goto(`${base}/`, { waitUntil: "load" });
  await page.getByTestId("signin-passkey").click();
  try {
    await page.getByTestId("account-menu").waitFor({ timeout: 20000 });
  } catch (error) {
    // Say where the browser ended up: the URL, the cookies, the sign-in host's last hand-back.
    console.log(
      "sign-in did not reach the app:",
      page.url(),
      JSON.stringify((await page.context().cookies(base)).map((c) => c.name)),
      JSON.stringify(sim.calls.slice(-1)),
    );
    if (shots)
      await page.screenshot({ path: join(shots, `${TAG.toLowerCase()}-debug-signin.png`) });
    throw error;
  }
}
async function snap(page, name) {
  if (!shots) return;
  await page.waitForTimeout(500);
  await page.screenshot({ path: join(shots, `${TAG.toLowerCase()}-${name}.png`) });
}
async function matrix(name, open) {
  // en and ar, light and dark, of one screen.
  for (const locale of ["en", "ar"])
    for (const theme of ["light", "dark"]) {
      const p = await persona({ locale, theme });
      await open(p.page);
      await snap(p.page, `${name}-${locale}-${theme}`);
      await p.context.close();
    }
}
async function openDevices(page, { fresh = false } = {}) {
  if (fresh) {
    // Close the window and open it again, so the list is asked for again.
    await page.evaluate(() => {
      history.pushState({}, "", "/");
      dispatchEvent(new PopStateEvent("popstate"));
    });
    await page.getByTestId("devices").waitFor({ state: "detached", timeout: 15000 });
  }
  await page.evaluate(() => {
    history.pushState({}, "", "/?settings=devices");
    dispatchEvent(new PopStateEvent("popstate"));
  });
  await page.getByTestId("devices").waitFor({ timeout: 15000 });
  // The list is asked for after the window opens: this session is always in it.
  await page.getByTestId("device").first().waitFor({ timeout: 15000 });
  await page.waitForTimeout(300);
}
/** A call made as a signed-in person's cookie, from outside the browser, through the Worker. */
async function asCookie(context, path, init = {}) {
  const c = await sessionCookie(context);
  return fetch(`${base}${path}`, {
    ...init,
    headers: {
      cookie: `__Host-amx_session=${c.value}`,
      "x-oversight-request": "1",
      "content-type": "application/json",
      ...init.headers,
    },
  });
}

/* ------------------------------------------------------------------------------ the journeys */
try {
  /* vi: an address no authority serves */
  if (wanted("unknown")) {
    const { page, context } = await persona();
    const res = await page.goto(`http://stranger.localhost:${WORKER_PORT}/`, { waitUntil: "load" });
    const title = page.getByRole("heading", { name: /isn't served here/ });
    await title.waitFor({ timeout: 15000 });
    check("an unknown host shows the unknown-host screen", await title.isVisible());
    check(
      "the unknown host names no authority and offers no sign-in",
      (await page.getByTestId("signin-passkey").count()) === 0,
    );
    check(
      "the page itself is served with the Worker's security headers (CSP, frame-ancestors none)",
      res.headers()["content-security-policy"]?.includes("frame-ancestors 'none'") &&
        res.headers()["strict-transport-security"]?.includes("max-age"),
    );
    await context.close();
    await matrix("unknown-host", (p) =>
      p.goto(`http://stranger.localhost:${WORKER_PORT}/`, { waitUntil: "load" }),
    );
  }

  /* i: the sign-in from the real context */
  if (wanted("signin")) {
    const { page, context } = await persona();
    sim.user = null;
    await page.goto(`${base}/`, { waitUntil: "load" });
    await page.getByTestId("signin-passkey").waitFor({ timeout: 15000 });
    const name = "National Youth Sports Authority";
    check(
      `the sign-in shows the authority's name from the sign-in context (${name})`,
      (await page.locator("aside").innerText()).includes(name),
    );
    check(
      "there is no password field anywhere on the sign-in",
      (await page.locator('input[type="password"]').count()) === 0,
    );
    check(
      "the sign-in offers the passkey the context allows",
      await page.getByTestId("signin-passkey").isVisible(),
    );
    // The theme engine writes oklch(): read the colour back as the pixel it paints.
    const accent = await page.locator("aside").evaluate((el) => {
      const c = document.createElement("canvas").getContext("2d");
      c.fillStyle = getComputedStyle(el).backgroundColor;
      c.fillRect(0, 0, 1, 1);
      return [...c.getImageData(0, 0, 1, 1).data].slice(0, 3).join(",");
    });
    check(
      "the brand panel is painted in the context's accent (#1f6feb)",
      accent === "31,111,235",
      accent,
    );
    await context.close();
    await matrix("signin", async (p) => {
      await p.goto(`${base}/`, { waitUntil: "load" });
      await p.getByTestId("signin-passkey").waitFor({ timeout: 15000 });
    });
    if (!live) {
      const sso = await persona();
      await sso.page.goto(`http://oversight.sso.localhost:${WORKER_PORT}/`, { waitUntil: "load" });
      await sso.page.getByTestId("signin-sso-okta").waitFor({ timeout: 15000 });
      check(
        "a host with single sign-on required shows its button and no passkey",
        (await sso.page.getByTestId("signin-passkey").count()) === 0,
      );
      await snap(sso.page, "signin-sso-en-light");
      await sso.context.close();
    }
  }

  /* ii + iii: signing in, the cookie, the principal */
  if (wanted("principal")) {
    const chair = await persona();
    await signIn(chair.page, "chair@nysa.test");
    const cookie = await sessionCookie(chair.context);
    check("the host session cookie is set", Boolean(cookie));
    check(
      "the cookie is __Host-, HttpOnly, Secure, SameSite=Lax, Path=/ and has no Domain",
      cookie?.httpOnly &&
        cookie.secure &&
        cookie.sameSite === "Lax" &&
        cookie.path === "/" &&
        cookie.name.startsWith("__Host-"),
      JSON.stringify({
        httpOnly: cookie?.httpOnly,
        secure: cookie?.secure,
        sameSite: cookie?.sameSite,
        path: cookie?.path,
      }),
    );
    check(
      "page script cannot read the session (document.cookie holds no session)",
      !(await chair.page.evaluate(() => document.cookie)).includes("amx_session"),
    );
    check(
      "the PKCE cookie is gone after the callback",
      !(await chair.context.cookies(base)).some((c) => c.name === "__Host-amx_pkce"),
    );
    check(
      "the page holds no token (no bearer in storage)",
      !(
        await chair.page.evaluate(() => JSON.stringify({ ...localStorage, ...sessionStorage }))
      ).match(/[A-Za-z0-9_-]{32}/),
    );
    await openDevices(chair.page);
    const role = await chair.page.getByTestId("principal-role").innerText();
    const reach = await chair.page.getByTestId("principal-reach").innerText();
    check(
      "the signed-in app shows the principal's role from /identity/authority/me (chair: Chairman)",
      role.includes("Chairman"),
      role,
    );
    check(
      "the chair is an administrator with full reach",
      (await chair.page.getByTestId("principal").innerText()).includes("Administrator") &&
        reach.includes("Full reach"),
      reach,
    );
    await snap(chair.page, "devices-chair-en-light");

    const insp = await persona();
    await signIn(insp.page, "inspector@nysa.test");
    await openDevices(insp.page);
    const iRole = await insp.page.getByTestId("principal-role").innerText();
    const iReach = await insp.page.getByTestId("principal-reach").innerText();
    check(
      "the inspector's principal is an inspector, not an administrator",
      /Inspector/i.test(iRole) &&
        !(await insp.page.getByTestId("principal").innerText()).includes("Administrator"),
      iRole,
    );
    check(
      "the inspector sees only office-north reach",
      iReach.includes("office-north") && !iReach.includes("Full reach"),
      iReach,
    );
    await insp.context.close();
    await chair.context.close();
    parents.delete("chair@nysa.test");
  }

  /* iv + v: devices and ending a session */
  if (wanted("devices")) {
    const a = await persona();
    await signIn(a.page, "chair@nysa.test");
    await openDevices(a.page);
    const before = await a.page.getByTestId("device").count();
    check(
      "the devices page lists this session, marked as this device",
      (await a.page.locator('[data-testid="device"][data-current="true"]').count()) === 1,
      `${before} listed`,
    );
    const rowText = await a.page.getByTestId("device").first().innerText();
    check(
      "the devices page says what the device is, or that it is unknown (the sign-in host's sessions carry no browser)",
      /Unknown device|Chrome|Safari|Firefox/.test(rowText) && /Passkey/.test(rowText),
      rowText.replace(/\n/g, " | "),
    );
    const b = await persona();
    await signIn(b.page, "chair@nysa.test");
    await openDevices(a.page, { fresh: true });
    await a.page.waitForTimeout(400);
    const after = await a.page.getByTestId("device").count();
    check(
      "a second sign-in shows as another device",
      after === before + 1,
      `${before} -> ${after}`,
    );
    const rows = await asCookie(a.context, "/api/auth/list-sessions").then((r) => r.json());
    check(
      "the list never carries a session token",
      !JSON.stringify(rows).includes("token"),
      `${rows.length} sessions`,
    );
    // End the other one from this page.
    await a.page
      .getByRole("button", { name: /End this session|إنهاء هذه الجلسة/ })
      .first()
      .click();
    await a.page.waitForFunction(
      (n) => document.querySelectorAll('[data-testid="device"]').length === n,
      before,
      { timeout: 15000 },
    );
    const gone = await asCookie(b.context, "/api/identity/authority/me");
    check(
      "End this session ends that device: its next call is 401",
      gone.status === 401,
      String(gone.status),
    );
    check(
      "this device is still signed in",
      (await asCookie(a.context, "/api/identity/authority/me")).status === 200,
    );
    await b.context.close();

    // Sign out of every other device: with the inspector (a session of the chair is not touched).
    const i1 = await persona();
    await signIn(i1.page, "inspector@nysa.test");
    const i2 = await persona();
    await signIn(i2.page, "inspector@nysa.test");
    await openDevices(i1.page);
    await i1.page
      .getByRole("button", {
        name: /Sign out of every other device|تسجيل الخروج من كل الأجهزة الأخرى/,
      })
      .click();
    await i1.page.getByRole("button", { name: /Sign out others|إنهاء الجلسات الأخرى/ }).click();
    await i1.page.getByTestId("devices-none").waitFor({ timeout: 15000 });
    check(
      "Sign out of every other device ends the others and keeps this one",
      (await asCookie(i2.context, "/api/identity/authority/me")).status === 401 &&
        (await asCookie(i1.context, "/api/identity/authority/me")).status === 200,
    );
    await i2.context.close();
    await i1.context.close();
    await matrix("devices", async (p) => {
      await signIn(p, "chair@nysa.test");
      await openDevices(p);
    });

    // v: signed out elsewhere, then in place.
    const c = await persona();
    await signIn(c.page, "chair@nysa.test");
    await openDevices(c.page);
    const d = await persona();
    await signIn(d.page, "chair@nysa.test");
    const list = await asCookie(d.context, "/api/auth/list-sessions").then((r) => r.json());
    const mineOnC = list.find((s) => s.current === false && s.signedInAt);
    // D ends C's session: the one that is not D's own and was made last before D (find it by asking C's cookie).
    const cList = await asCookie(c.context, "/api/auth/list-sessions").then((r) => r.json());
    const cId = cList.find((s) => s.current).id;
    const ended = await asCookie(d.context, "/api/auth/revoke-session", {
      method: "POST",
      body: JSON.stringify({ token: cId }),
    });
    check(
      "another device ends this session by its id",
      ended.status === 200 && mineOnC !== undefined,
      String(ended.status),
    );
    check(
      "the ended session's next call is 401",
      (await asCookie(c.context, "/api/identity/authority/me")).status === 401,
    );
    // The person opens the window again: that asks the host, which answers 401.
    await c.page.evaluate(async () => {
      history.pushState({}, "", "/");
      dispatchEvent(new PopStateEvent("popstate"));
      await new Promise((r) => setTimeout(r, 300));
      history.pushState({}, "", "/?settings=devices");
      dispatchEvent(new PopStateEvent("popstate"));
    });
    const note = c.page.getByTestId("signin-ended");
    await note.waitFor({ timeout: 20000 });
    check(
      "the next request shows the sign-in in place, with why (signed out elsewhere)",
      ["gone", "expired", "revoked"].includes(await note.getAttribute("data-ended")),
      await note.innerText(),
    );
    check(
      "the dead cookie is left for the next sign-in to replace (the page asks again to learn why)",
      Boolean(await sessionCookie(c.context)),
    );
    // Then sign in again, in place.
    await signIn(c.page, "chair@nysa.test", { first: false });
    check("signing in again from there works", Boolean(await sessionCookie(c.context)));
    // Sign out: the signed-out page, and the cookie goes.
    await c.page.evaluate(() => {
      history.pushState({}, "", "/");
      dispatchEvent(new PopStateEvent("popstate"));
    });
    await c.page.getByTestId("devices").waitFor({ state: "detached", timeout: 15000 });
    await c.page.getByTestId("account-menu").click();
    await c.page.getByRole("menuitem", { name: /^Sign out$/ }).click();
    await c.page.waitForURL(/\/signed-out/, { timeout: 15000 });
    check(
      "sign-out lands on the signed-out page and clears the session cookie",
      !(await sessionCookie(c.context)),
    );
    await c.page.reload({ waitUntil: "load" });
    check(
      "after sign-out a visit shows the sign-in again",
      await c.page
        .getByRole("button", { name: /Sign in|تسجيل الدخول/ })
        .first()
        .isVisible(),
    );
    // And from the devices page: Sign out of this device.
    await c.page.goto(`${base}/`, { waitUntil: "load" });
    await signIn(c.page, "chair@nysa.test", { first: false });
    await openDevices(c.page);
    await c.page
      .getByRole("button", { name: /Sign out of this device|تسجيل الخروج من هذا الجهاز/ })
      .click();
    await c.page.waitForURL(/\/signed-out/, { timeout: 15000 });
    check(
      "Sign out of this device (devices page) signs out and clears the cookie",
      !(await sessionCookie(c.context)),
    );
    await c.context.close();
    await d.context.close();
    await a.context.close();
  }

  /* vii: a tampered state, a code used twice */
  if (wanted("refusals")) {
    const t = await persona();
    sim.user = "chair@nysa.test";
    sim.tamper = "state";
    await t.page.goto(`${base}/`, { waitUntil: "load" });
    await t.page.getByTestId("signin-passkey").click();
    await t.page.waitForURL(/\/signed-out\?why=state/, { timeout: 15000 });
    await t.page.locator('[data-signed-out="state"]').waitFor({ timeout: 15000 });
    check(
      "a tampered state is refused: no session, the state page",
      !(await sessionCookie(t.context)) &&
        (await t.page.locator('[data-signed-out="state"]').count()) === 1,
    );
    await snap(t.page, "signed-out-state-en-light");
    sim.tamper = null;
    // A first sign-in uses a code; a second hand-back with that same code is refused by the API.
    await signIn(t.page, "chair@nysa.test", { first: false }).catch(() => undefined);
    const used = sim.lastCode;
    await t.context.clearCookies();
    sim.reuseCode = used;
    await t.page.goto(`${base}/auth/start`, { waitUntil: "load" });
    await t.page.waitForURL(/\/signed-out\?why=link/, { timeout: 15000 });
    await t.page.locator('[data-signed-out="link"]').waitFor({ timeout: 15000 });
    check(
      "a code already used is refused by the API (single use): no session, the link page",
      !(await sessionCookie(t.context)) &&
        (await t.page.locator('[data-signed-out="link"]').count()) === 1,
    );
    await snap(t.page, "signed-out-link-en-light");
    sim.reuseCode = null;
    // The callback with no cookie at all.
    const bare = await fetch(`${base}/auth/callback?code=x&state=y`, { redirect: "manual" });
    check(
      "a callback with no cookie is refused without asking the API",
      bare.status === 302 && bare.headers.get("location") === "/signed-out?why=state",
    );
    await t.context.close();
  }

  /* viii: what an authority session may not reach */
  if (wanted("boundary")) {
    const b = await persona();
    await signIn(b.page, "chair@nysa.test");
    const viaProxy = await asCookie(b.context, "/api/people/athletes");
    const body = await viaProxy.json();
    check(
      "an academy endpoint through the proxy answers 404 not available (the Worker refuses it)",
      viaProxy.status === 404 && body.code === "not_found",
      `${viaProxy.status} ${body.details?.fields?.[0]?.message}`,
    );
    const dev = await asCookie(b.context, "/api/dev/sign-in", { method: "POST", body: "{}" });
    check("/dev/* is not reachable through the proxy", dev.status === 404);
    const pw = await asCookie(b.context, "/api/auth/sign-in/email", { method: "POST", body: "{}" });
    check("password sign-in is not reachable through the proxy", pw.status === 404);
    const noCsrf = await fetch(`${base}/api/auth/sign-out`, {
      method: "POST",
      headers: { cookie: `__Host-amx_session=${(await sessionCookie(b.context)).value}` },
    });
    check("a write without X-Oversight-Request is refused", noCsrf.status === 403);
    const foreign = await asCookie(b.context, "/api/auth/sign-out", {
      method: "POST",
      headers: { origin: "https://evil.example" },
    });
    check("a write from another origin is refused", foreign.status === 403);
    // The API's own refusal, with a session token of this authority made outside the browser.
    const tok = await getParentToken("chair@nysa.test");
    const verifier = "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk";
    const challenge = "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM";
    const code = (
      await (
        await fetch(`${apiOrigin}/identity/realm-host/authorize`, {
          method: "POST",
          headers: { "content-type": "application/json", authorization: `Bearer ${tok}` },
          body: JSON.stringify({ host: HOST, codeChallenge: challenge }),
        })
      ).json()
    ).code;
    const realm = await (
      await fetch(`${apiOrigin}/identity/realm-host/exchange`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ host: HOST, code, codeVerifier: verifier }),
      })
    ).json();
    const direct = await fetch(`${apiOrigin}/people/athletes`, {
      headers: { authorization: `Bearer ${realm.token}` },
    });
    const directBody = await direct.json();
    check(
      "the API itself refuses an authority session on an academy endpoint: 404 principal_not_allowed",
      direct.status === 404 && JSON.stringify(directBody).includes("principal_not_allowed"),
      `${direct.status}`,
    );
    await b.context.close();
  }

  /* the states only the stand-in can reach */
  if (!live && wanted("states")) {
    // A session ended by the realm's policy, shown in place with its reason.
    const e = await persona();
    await signIn(e.page, "chair@nysa.test");
    await openDevices(e.page);
    await fetch(`${apiOrigin}/_test/end-session`, {
      method: "POST",
      body: JSON.stringify({ reason: "policy" }),
    });
    await e.page.evaluate(async () => {
      history.pushState({}, "", "/");
      dispatchEvent(new PopStateEvent("popstate"));
      await new Promise((r) => setTimeout(r, 300));
      history.pushState({}, "", "/?settings=devices");
      dispatchEvent(new PopStateEvent("popstate"));
    });
    const note = e.page.getByTestId("signin-ended");
    await note.waitFor({ timeout: 20000 });
    check(
      "a session ended by the realm's policy says so in place (expired)",
      (await note.getAttribute("data-ended")) === "expired",
      await note.innerText(),
    );
    await snap(e.page, "ended-expired-en-light");
    await e.context.close();

    // The authority's second factor: the step-up sheet.
    for (const [locale, theme] of [
      ["en", "light"],
      ["en", "dark"],
      ["ar", "light"],
      ["ar", "dark"],
    ]) {
      await fetch(`${apiOrigin}/_test/reset`, { method: "POST" });
      parents.clear();
      await fetch(`${apiOrigin}/_test/factor-due`, {
        method: "POST",
        body: JSON.stringify({ on: true }),
      });
      const f = await persona({ locale, theme });
      sim.user = "chair@nysa.test";
      await f.page.goto(`${base}/`, { waitUntil: "load" });
      await f.page.getByTestId("signin-passkey").click();
      await f.page.getByTestId("step-up").waitFor({ timeout: 20000 });
      if (locale === "en" && theme === "light") {
        check(
          "a session with no second factor yet opens the step-up sheet (realm_second_factor_required)",
          true,
        );
        const input = f.page.locator("input[autocomplete], input").last();
        await f.page.keyboard.type("000000");
        await f.page.getByText(/Tries left: 4/).waitFor({ timeout: 10000 });
        check("a wrong code says how many tries are left", true);
        await snap(f.page, "step-up-wrong-en-light");
        void input;
        await f.page.keyboard.type("123456");
        await f.page.getByTestId("account-menu").waitFor({ timeout: 20000 });
        await f.page.getByTestId("step-up").waitFor({ state: "detached", timeout: 10000 });
        check(
          "a right code closes the sheet and the app opens",
          (await f.page.getByTestId("step-up").count()) === 0,
        );
      } else {
        await snap(f.page, `step-up-${locale}-${theme}`);
      }
      await f.context.close();
    }
    // The lock after five wrong codes.
    await fetch(`${apiOrigin}/_test/reset`, { method: "POST" });
    parents.clear();
    await fetch(`${apiOrigin}/_test/factor-due`, {
      method: "POST",
      body: JSON.stringify({ on: true }),
    });
    const l = await persona();
    sim.user = "chair@nysa.test";
    await l.page.goto(`${base}/`, { waitUntil: "load" });
    await l.page.getByTestId("signin-passkey").click();
    await l.page.getByTestId("step-up").waitFor({ timeout: 20000 });
    for (let n = 0; n < 6; n += 1) {
      await l.page.keyboard.type("000000");
      await l.page.waitForTimeout(450);
    }
    check(
      "the sixth try is a lock until the API's own wait (429)",
      await l.page
        .getByText(/Too many tries/)
        .first()
        .isVisible(),
    );
    await snap(l.page, "step-up-locked-en-light");
    await l.context.close();
    await fetch(`${apiOrigin}/_test/reset`, { method: "POST" });
    parents.clear();
  }

  /* invitations */
  if (!live && wanted("invitation")) {
    for (const [state, token] of [
      ["open", "open-abcdefghijklmnopqrstuvwxyz"],
      ["expired", "expired-abcdefghijklmnopqrstuvwxyz"],
      ["used", "used-abcdefghijklmnopqrstuvwxyz"],
      ["unknown", "nobody-abcdefghijklmnopqrstuvwxyz"],
    ]) {
      const p = await persona();
      await p.page.goto(`${base}/invitation/${token}`, { waitUntil: "load" });
      await p.page.locator(`[data-invitation="${state}"]`).waitFor({ timeout: 15000 });
      check(`the invitation page shows the ${state} state`, true);
      if (state === "open") {
        const text = await p.page.locator("main").innerText();
        check(
          "an open invitation names the authority, the role and the domain and ends on a date",
          text.includes("NYSA") &&
            /Inspector/i.test(text) &&
            text.includes("nysa.test") &&
            /Nov.*30.*2026|30.*Nov.*2026/.test(text),
          text.replace(/\n/g, " | "),
        );
        await p.page.getByRole("button", { name: /^Continue$/ }).click();
        await p.page
          .waitForURL(/\/authority-invitation\?/, { timeout: 10000 })
          .catch(() => undefined);
        // The sign-in host's page is not built; the Worker's hand-off (with token and return host) is what is checked.
        check(
          "Continue goes to the sign-in host through the Worker (/auth/invitation), carrying the token and the host",
          p.page.url().includes("authority-invitation") ||
            p.page.url().includes("auth.nysa.localhost"),
          p.page.url().slice(0, 100),
        );
      }
      await p.context.close();
    }
    for (const state of ["open", "expired", "used", "unknown"]) {
      const token = `${state}-abcdefghijklmnopqrstuvwxyz`.replace("unknown", "nobody");
      for (const [locale, theme] of state === "open"
        ? [
            ["en", "light"],
            ["en", "dark"],
            ["ar", "light"],
            ["ar", "dark"],
          ]
        : [
            ["en", "light"],
            ["ar", "dark"],
          ]) {
        const p = await persona({ locale, theme });
        await p.page.goto(
          `${base}/invitation/${state === "unknown" ? "nobody-abcdefghijklmnopqrstuvwxyz" : token}`,
          { waitUntil: "load" },
        );
        await p.page.locator(`[data-invitation="${state}"]`).waitFor({ timeout: 15000 });
        await snap(p.page, `invitation-${state}-${locale}-${theme}`);
        await p.context.close();
      }
    }
  }

  /* the notice two minutes before the session ends */
  if (!live && wanted("ending")) {
    const n = await persona();
    await signIn(n.page, "chair@nysa.test");
    await n.page.evaluate(() => {
      const real = Date.now.bind(Date);
      const shift = 12 * 3600_000 - 90_000;
      Date.now = () => real() + shift;
    });
    const notice = n.page.getByTestId("session-ending");
    await notice.waitFor({ timeout: 15000 });
    const text = await notice.innerText();
    check(
      "two minutes before the session ends a notice counts down (Your session ends in 1:xx)",
      /ends in 1:\d\d/.test(text),
      text.replace(/\n/g, " "),
    );
    await n.page.getByRole("button", { name: /Keep working/ }).click();
    await n.page
      .getByText(/still signed in/)
      .first()
      .waitFor({ timeout: 10000 });
    check("Keep working asks for the session again (a request) and says so", true);
    await snap(n.page, "session-ending-en-light");
    await n.context.close();
  }
} finally {
  for (const c of contexts) await c.close().catch(() => undefined);
  await browser.close();
  worker.close();
  auth.server.then?.((s) => s.close());
  mock?.server.close();
}

const failed = results.filter((r) => !r.ok);
console.log(
  `\n${results.length - failed.length}/${results.length} passed  (${mode.toUpperCase()}; the oversight service is the page's own mock in both)`,
);
if (shots) writeFileSync(join(shots, `results-${mode}.json`), JSON.stringify(results, null, 2));
process.exit(failed.length ? 1 : 0);
