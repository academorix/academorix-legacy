/**
 * Website visibility at the edge (Website → Visibility; the API side is marketing
 * site-visibility.test.ts): the password form's Worker route (the API decides, the Worker only keeps
 * the signed value in one cookie), the access value's way to the app (never the visitor's other
 * cookies), and the holding modes' closed robots.txt, empty sitemap, closed llms.txt and noindex.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import {
  BODY_MAX_BYTES,
  readCappedBody,
  withBodyCap,
  withoutCredentials,
} from "../../src/functions/edge-request.function.ts";
import { outageCopies, withOutageCopy } from "../../src/constants/outage-copy.constant.ts";
import { robotsFile, siteOpen } from "../../src/functions/seo.function.ts";
import {
  SITE_ACCESS_COOKIE,
  SITE_ACCESS_HEADER,
  SITE_ACCESS_PATH,
  MAX_FORM_BYTES,
  accessCookieOf,
  accessSetCookie,
  handleSiteAccess,
  isAccessNotice,
  isSiteAccessPath,
  safeNext,
  siteAccessHeaders,
  withNotice,
  withSiteAccess,
} from "../../src/functions/site-access.function.ts";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const read = (...p) => readFileSync(join(root, ...p), "utf8");

const HOST = "https://falcons.academorix.site";
const VALUE = `${Math.floor(Date.now() / 1000) + 3600}.${"a".repeat(43)}`;
const SESSION = "__Secure-academorix.session_token=console-session";

test("the access value is read from the site's one cookie, and only when well formed", () => {
  assert.equal(accessCookieOf(`${SITE_ACCESS_COOKIE}=${VALUE}`), VALUE);
  assert.equal(accessCookieOf(`${SESSION}; ${SITE_ACCESS_COOKIE}=${VALUE}; theme=dark`), VALUE);
  for (const bad of [
    null,
    "",
    SESSION,
    `${SITE_ACCESS_COOKIE}=`,
    `${SITE_ACCESS_COOKIE}=not-a-value`,
    `${SITE_ACCESS_COOKIE}=${VALUE}x`,
    `amx-site-access=${VALUE}`,
  ])
    assert.equal(accessCookieOf(bad), null, String(bad));
});

test("only the access value travels on to the app; every other credential is dropped", () => {
  const visit = new Request(`${HOST}/programmes`, {
    headers: {
      cookie: `${SESSION}; ${SITE_ACCESS_COOKIE}=${VALUE}`,
      authorization: "Bearer visitor",
    },
  });
  const app = withoutCredentials(withSiteAccess(visit));
  assert.equal(app.headers.get(SITE_ACCESS_HEADER), VALUE);
  assert.equal(app.headers.has("cookie"), false);
  assert.equal(app.headers.has("authorization"), false);
});

test("a visitor can not send the internal header themselves", () => {
  const forged = new Request(`${HOST}/`, { headers: { [SITE_ACCESS_HEADER]: VALUE } });
  assert.equal(withSiteAccess(forged).headers.has(SITE_ACCESS_HEADER), false);
  const swapped = new Request(`${HOST}/`, {
    headers: {
      [SITE_ACCESS_HEADER]: `${Math.floor(Date.now() / 1000) + 60}.${"b".repeat(43)}`,
      cookie: `${SITE_ACCESS_COOKIE}=${VALUE}`,
    },
  });
  assert.equal(withSiteAccess(swapped).headers.get(SITE_ACCESS_HEADER), VALUE);
  const plain = new Request(`${HOST}/`);
  assert.equal(withSiteAccess(plain), plain);
});

test("the cookie is this host's only, unreadable by script, sent on top-level visits, at most 7 days", () => {
  const c = accessSetCookie(VALUE, 168 * 3600);
  assert.match(c, new RegExp(`^${SITE_ACCESS_COOKIE}=${VALUE.replace(".", "\\.")};`));
  for (const part of ["Path=/", "HttpOnly", "Secure", "SameSite=Lax", "Max-Age=604800"])
    assert.ok(c.includes(part), part);
  assert.equal(/domain=/i.test(c), false);
  assert.ok(SITE_ACCESS_COOKIE.startsWith("__Host-"));
  assert.ok(accessSetCookie(VALUE, 10 * 24 * 3600).includes("Max-Age=604800"));
});

test("the way back is a path on this host only", () => {
  assert.equal(safeNext("/ar/programmes?sport=football"), "/ar/programmes?sport=football");
  assert.equal(safeNext("/?access=wrong"), "/");
  for (const bad of [
    "//evil.example/",
    "https://evil.example/",
    "/\\evil.example",
    "javascript:alert(1)",
    " /",
    SITE_ACCESS_PATH,
    "x".repeat(400),
    null,
    42,
  ])
    assert.equal(safeNext(bad), "/", String(bad));
  assert.equal(withNotice("/ru", "wait"), "/ru?access=wait");
  assert.equal(isAccessNotice("wrong"), true);
  assert.equal(isAccessNotice("other"), false);
  assert.equal(isSiteAccessPath("/~site-access"), true);
  assert.equal(isSiteAccessPath("/~site-access/"), true);
  assert.equal(isSiteAccessPath("/ar/~site-access"), false);
});

/** A password post as the holding page's form sends it. */
const post = (fields, headers = {}) =>
  new Request(`${HOST}${SITE_ACCESS_PATH}`, {
    method: "POST",
    headers: {
      "content-type": "application/x-www-form-urlencoded",
      origin: HOST,
      "cf-connecting-ip": "203.0.113.7",
      cookie: SESSION,
      ...headers,
    },
    body: new URLSearchParams(fields).toString(),
  });

/** A stand-in API: records what reached it and answers `answer`. */
function api(answer, status = 200) {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url: String(url), init });
    return new Response(JSON.stringify(answer), {
      status,
      headers: { "content-type": "application/json" },
    });
  };
  return { calls, fetchImpl };
}

const ENV = {
  ACADEMORIX_API_URL: "https://api.example.test",
  EDGE_WORKER_SHARED_SECRET: "p".repeat(40),
};

test("a right password: the API's signed value goes into the cookie and the visitor goes back", async () => {
  const { calls, fetchImpl } = api({ outcome: "ok", token: VALUE, maxAgeSeconds: 604800 });
  const res = await handleSiteAccess(
    post({ password: "Falcons-preview-2026", next: "/ar/programmes" }),
    ENV,
    fetchImpl,
  );
  assert.equal(res.status, 303);
  assert.equal(res.headers.get("location"), "/ar/programmes");
  assert.match(res.headers.get("set-cookie") ?? "", new RegExp(`^${SITE_ACCESS_COOKIE}=`));
  assert.equal(res.headers.get("cache-control"), "private, no-store");
  // The API got the host and the password in the body, the visitor's address with our proof, and
  // never the visitor's cookies.
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, "https://api.example.test/sites/access");
  assert.deepEqual(JSON.parse(calls[0].init.body), {
    host: "falcons.academorix.site",
    password: "Falcons-preview-2026",
  });
  assert.equal(calls[0].init.headers["X-Forwarded-For"], "203.0.113.7");
  assert.equal(calls[0].init.headers["X-Academorix-Edge-Proof"], ENV.EDGE_WORKER_SHARED_SECRET);
  assert.equal(JSON.stringify(calls[0].init.headers).includes("session_token"), false);
  assert.equal(calls[0].init.redirect, "manual");
  // The password is never in an address.
  assert.equal(res.headers.get("location").includes("Falcons"), false);
});

test("a wrong password, too many tries or an API it can't reach: back with a notice, no cookie", async () => {
  for (const [answer, status, notice] of [
    [{ outcome: "wrong", token: null, maxAgeSeconds: null }, 200, "wrong"],
    [{ outcome: "rate_limited", token: null, maxAgeSeconds: null }, 200, "wait"],
    [{}, 500, "off"],
    // A malformed value is never put in the cookie.
    [{ outcome: "ok", token: "forged", maxAgeSeconds: 600 }, 200, "off"],
  ]) {
    const { fetchImpl } = api(answer, status);
    const res = await handleSiteAccess(post({ password: "guess", next: "/" }), ENV, fetchImpl);
    assert.equal(res.status, 303);
    assert.equal(res.headers.get("location"), `/?access=${notice}`);
    assert.equal(res.headers.has("set-cookie"), false);
  }
  // A site that is not protected (any more): back to the page, plainly.
  const { fetchImpl } = api({ outcome: "not_protected", token: null, maxAgeSeconds: null });
  const res = await handleSiteAccess(post({ password: "x", next: "/ru" }), ENV, fetchImpl);
  assert.equal(res.headers.get("location"), "/ru");
});

test("only a same-origin POST is read; without the proof no visitor address is forwarded", async () => {
  const { calls, fetchImpl } = api({ outcome: "wrong", token: null, maxAgeSeconds: null });
  assert.equal(
    (await handleSiteAccess(new Request(`${HOST}${SITE_ACCESS_PATH}`), ENV, fetchImpl)).status,
    405,
  );
  const cross = await handleSiteAccess(
    post({ password: "x" }, { origin: "https://evil.example" }),
    ENV,
    fetchImpl,
  );
  assert.equal(cross.status, 403);
  assert.equal(calls.length, 0);
  await handleSiteAccess(
    post({ password: "x" }),
    { ACADEMORIX_API_URL: ENV.ACADEMORIX_API_URL },
    fetchImpl,
  );
  assert.equal(calls[0].init.headers["X-Forwarded-For"], undefined);
  const empty = await handleSiteAccess(post({ password: "", next: "/" }), ENV, fetchImpl);
  assert.equal(empty.headers.get("location"), "/?access=wrong");
  assert.equal(calls.length, 1);
});

test("the Worker answers the form itself, before the app, and still drops every credential", () => {
  const entry = read("src", "worker", "custom-worker.mjs");
  assert.match(entry, /from "\.\.\/functions\/site-access\.function\.ts"/);
  const access = entry.indexOf("isSiteAccessPath(path)");
  const app = entry.indexOf("openNext.fetch(withoutCredentials(request)");
  assert.ok(access > 0 && app > access, "the form is answered before the app runs");
  assert.match(entry, /const request = withSiteAccess\(arrived\)/);
  assert.match(entry, /handleSiteAccess\(arrived, env\)/);
});

test("a holding mode is never listed: robots.txt closed, the sitemap empty, llms.txt closed", () => {
  // The lookup answers no site for a holding mode (the API's resolve is a miss), so the three
  // files see what they see for an unknown host.
  assert.deepEqual(
    robotsFile({ primaryHost: null, noIndex: false, indexable: true }).rules.map((r) => r.disallow),
    ["/", "/"],
  );
  assert.equal(siteOpen({ primaryHost: null, noIndex: false, indexable: true }), false);
  assert.match(read("src", "src", "app", "sitemap.ts"), /if \(!found\) return \[\];/);
  // An unlocked password-mode site is "don't index": closed the same way (its noIndex).
  assert.deepEqual(
    robotsFile({
      primaryHost: "falcons.academorix.site",
      noIndex: true,
      indexable: true,
    }).rules.map((r) => r.disallow),
    ["/", "/"],
  );
  assert.equal(
    siteOpen({ primaryHost: "falcons.academorix.site", noIndex: true, indexable: true }),
    false,
  );
});

test("an unlocked password-mode site is drawn as don't index, and never kept for anyone else", () => {
  const src = read("src", "functions", "site.function.ts");
  assert.match(src, /noIndex: true/);
  assert.match(src, /raw = unlisted\(unlocked\)/);
  // The unlocked answer is fetched outside the per-host cache and never stored as the host's
  // last good copy for an outage.
  // One writer of the kept copies: the per-host cached lookup, through withOutageCopy.
  assert.equal((src.match(/withOutageCopy\(lastGood,/g) ?? []).length, 1);
  assert.equal((src.match(/lastGood\.keep\(/g) ?? []).length, 0);
  assert.match(src, /withOutageCopy\(lastGood, host, stamp, lookup,/);
  const unlocked = src.slice(src.indexOf("async function unlockedSite("));
  assert.match(unlocked, /cache: "no-store"/);
  assert.match(unlocked, /"X-Site-Access": access/);
  assert.match(unlocked, /redirect: "manual"/);
});

test("the holding page says noindex and is drawn on every path", () => {
  const page = read("src", "src", "app", "[locale]", "[[...path]]", "page.tsx");
  assert.match(
    page,
    /robots: \{ index: false, follow: false, googleBot: \{ index: false, follow: false \} \}/,
  );
  // Before anything else of the site: no page of a site that is not live is ever drawn.
  const held = page.indexOf("const held = await holding(params, searchParams);");
  assert.ok(
    held > 0 && held < page.lastIndexOf("const view = await notFoundView(params, searchParams);"),
  );
  const holding = read("src", "components", "site", "holding.tsx");
  assert.match(holding, /seo: \{ noIndex: true \}/);
  // The password goes only to the Worker's route, by POST; the notify form is the site's own form.
  assert.match(holding, /<form action=\{SITE_ACCESS_PATH\} className="st-form" method="post">/);
  assert.match(holding, /<EnquiryWidgetBody/);
});

// --- round 2 (security review): body caps, pictures and files, the outage copy -----------------------

/** A body sent in `chunks` pieces of `size` bytes with no Content-Length (chunked). */
function chunked(chunks, size) {
  let sent = 0;
  return new ReadableStream({
    pull(controller) {
      if (sent >= chunks) return controller.close();
      sent += 1;
      controller.enqueue(new Uint8Array(size).fill(97));
    },
  });
}

const streamed = (url, method, body, headers = {}) =>
  new Request(url, { method, body, headers, duplex: "half" });

test("a body is counted as it streams: a chunked body past the cap is refused, unread past it", async () => {
  let pulled = 0;
  const stream = new ReadableStream({
    pull(controller) {
      pulled += 1;
      if (pulled > 100) return controller.close();
      controller.enqueue(new Uint8Array(1024));
    },
  });
  const req = streamed(`${HOST}/trial`, "POST", stream);
  assert.equal(req.headers.get("content-length"), null);
  assert.equal(await readCappedBody(req, 4096), null);
  // It stopped at the first chunk past the cap; the rest was never read.
  assert.ok(pulled <= 7, `read ${pulled} chunks`);
  // Under the cap, the bytes come back whole.
  const ok = await readCappedBody(streamed(`${HOST}/trial`, "POST", chunked(3, 1000)), 4096);
  assert.equal(ok?.byteLength, 3000);
  // A declared length over the cap is refused before anything is read; a malformed one too.
  const declared = new Request(`${HOST}/trial`, {
    method: "POST",
    body: "x",
    headers: { "content-length": "999999" },
  });
  assert.equal(await readCappedBody(declared, 4096), null);
});

test("every method with a body and every content type is held to the Worker's cap", async () => {
  const big = BODY_MAX_BYTES / 1024 + 1;
  for (const method of ["POST", "PUT", "PATCH", "DELETE"])
    for (const type of [
      "application/x-www-form-urlencoded",
      "multipart/form-data; boundary=x",
      "text/plain;charset=UTF-8",
      "application/json",
    ]) {
      const req = streamed(`${HOST}/register`, method, chunked(big, 1024), {
        "content-type": type,
      });
      assert.equal(await withBodyCap(req), null, `${method} ${type}`);
    }
  // Under the cap the app gets the same body, counted, with its true length.
  const small = await withBodyCap(
    streamed(`${HOST}/register`, "POST", chunked(2, 512), {
      "content-type": "text/plain;charset=UTF-8",
      "next-action": "abc",
    }),
  );
  assert.ok(small);
  assert.equal(small.headers.get("content-length"), "1024");
  assert.equal(small.headers.get("next-action"), "abc");
  assert.equal((await small.arrayBuffer()).byteLength, 1024);
  // An empty post stays a post.
  const empty = await withBodyCap(new Request(`${HOST}/register`, { method: "POST" }));
  assert.equal(empty?.method, "POST");
  // GET and HEAD carry no body and pass through untouched.
  const get = new Request(`${HOST}/`);
  assert.equal(await withBodyCap(get), get);
});

test("the Worker counts every body before anything reads it, and answers 413 past the cap", () => {
  const entry = read("src", "worker", "custom-worker.mjs");
  const cap = entry.indexOf("const arrived = await withBodyCap(incoming)");
  assert.ok(cap > 0, "the body is capped at the entry");
  assert.ok(cap < entry.indexOf("const request = withSiteAccess(arrived)"));
  assert.ok(cap < entry.indexOf("handleSiteAccess(arrived, env)"));
  assert.match(entry, /withResponseHeaders\(\s*tooLarge\(\)/);
});

test("the password form refuses a chunked body past its own cap, before the API is asked", async () => {
  const { calls, fetchImpl } = api({ outcome: "ok", token: VALUE, maxAgeSeconds: 604800 });
  const big = streamed(`${HOST}${SITE_ACCESS_PATH}`, "POST", chunked(6, 1024), {
    "content-type": "application/x-www-form-urlencoded",
    origin: HOST,
  });
  const res = await handleSiteAccess(big, ENV, fetchImpl);
  assert.equal(res.status, 413);
  assert.equal(res.headers.has("set-cookie"), false);
  assert.equal(calls.length, 0);
  assert.ok(MAX_FORM_BYTES <= 4096);
  // A chunked form under the cap is read as before.
  const body = new TextEncoder().encode(
    new URLSearchParams({ password: "Falcons-preview-2026", next: "/ru" }).toString(),
  );
  const small = streamed(
    `${HOST}${SITE_ACCESS_PATH}`,
    "POST",
    new ReadableStream({
      start(c) {
        c.enqueue(body.slice(0, 10));
        c.enqueue(body.slice(10));
        c.close();
      },
    }),
    { "content-type": "application/x-www-form-urlencoded", origin: HOST },
  );
  const ok = await handleSiteAccess(small, ENV, fetchImpl);
  assert.equal(ok.status, 303);
  assert.equal(ok.headers.get("location"), "/ru");
  assert.equal(JSON.parse(calls[0].init.body).password, "Falcons-preview-2026");
});

test("pictures and files carry the visitor's access value to the API, like a page", () => {
  assert.deepEqual(siteAccessHeaders(VALUE), { "X-Site-Access": VALUE });
  for (const bad of [null, undefined, "", "forged", `${VALUE}x`])
    assert.deepEqual(siteAccessHeaders(bad), {}, String(bad));
  for (const route of [
    "src/app/site-image/[key]/route.ts",
    "src/app/site-download/[key]/route.ts",
  ]) {
    const src = read(route);
    assert.match(src, /\.\.\.siteAccessHeaders\(req\.headers\.get\(SITE_ACCESS_HEADER\)\)/, route);
    // A refusal is the same uniform miss as any other (the API decides, the route does not).
    assert.match(
      src,
      /if \(api\.status !== 30|else if \(api\.status !== 200\) return miss\(\)/,
      route,
    );
  }
});

test("a site that stops being live never serves its old public copy in an outage", () => {
  const src = read("src", "functions", "site.function.ts");
  // Forgotten when the API says the host is not live (a miss; a holding page) and on a purge.
  const lookedUp = src.indexOf(
    "raw = await withOutageCopy(lastGood, host, stamp, lookup, (e) => !(e instanceof NoSite));",
  );
  assert.ok(lookedUp > 0);
  const miss = src.slice(src.indexOf("} catch (e) {", lookedUp));
  assert.match(
    miss.slice(0, 600),
    /if \(!\(e instanceof NoSite\)\) throw e;[^]*forgetSite\(host\);/,
  );
  // The stamp is read before the answer, and lives under the host's tag only (never the words').
  assert.ok(src.indexOf("const stamp = await siteStamp(origin, host);") < lookedUp);
  assert.match(
    src,
    /unstable_cache\(async \(\) => randomUUID\(\), \["sites-stamp", origin, host\], \{\n\s+revalidate: false,\n\s+tags: \[siteTag\(host\)\],/,
  );
  const holding = src.slice(src.indexOf("export const getHolding"));
  assert.match(holding, /forgetSite\(host\);/);
  assert.match(
    src,
    /export function forgetSite\(host: string\): void \{\n  lastGood\.delete\(host\);/,
  );
  const purge = read("src", "src", "app", "api", "revalidate", "route.ts");
  assert.match(
    purge,
    /revalidateTag\(siteTag\(host\), \{ expire: 0 \}\);\n    forgetSite\(host\);/,
  );
});

/**
 * Isolates sharing one data cache, as the sites Worker runs: each holds its own outage copies, the
 * stamp lives in the shared cache under the host's tag and a purge expires it there (and reaches
 * one isolate's `forgetSite` only).
 */
function sharedCache() {
  const stamps = new Map();
  let made = 0;
  return {
    stamp(host) {
      if (!stamps.has(host)) stamps.set(host, `stamp-${++made}`);
      return stamps.get(host);
    },
    purge(host) {
      stamps.delete(host);
    },
  };
}

class Outage extends Error {}
class NotLive extends Error {}
const isOutage = (e) => !(e instanceof NotLive);
const PUBLIC_COPY = { site: "the public site" };
const H = "falcons.academorix.site";

/** One visit in an isolate: read the stamp, then ask the API (up, down, or "not live"). */
const visit = (cache, copies, answer) =>
  withOutageCopy(
    copies,
    H,
    cache.stamp(H),
    async () => {
      if (answer === "down") throw new Outage("sites/resolve answered 503");
      if (answer === "not-live") throw new NotLive();
      return PUBLIC_COPY;
    },
    isOutage,
  );

test("an outage serves the kept public copy while the host has not been purged", async () => {
  const cache = sharedCache();
  const copies = outageCopies();
  assert.equal(await visit(cache, copies, "up"), PUBLIC_COPY);
  assert.equal(await visit(cache, copies, "down"), PUBLIC_COPY);
  assert.equal(await visit(cache, copies, "down"), PUBLIC_COPY);
});

test("after a mode switch's purge NO isolate serves its old public copy in an outage", async () => {
  const cache = sharedCache();
  const reached = outageCopies(); // the isolate the purge's POST landed in
  const others = [outageCopies(), outageCopies(), outageCopies()];
  for (const copies of [reached, ...others]) await visit(cache, copies, "up");
  // live -> password: the purge expires the shared tag (and forgets in one isolate only).
  cache.purge(H);
  reached.delete(H);
  // Then the API is down: every isolate fails rather than show the public site.
  for (const copies of [reached, ...others])
    await assert.rejects(visit(cache, copies, "down"), Outage);
  // And the copy is gone for good, even if the stamp were to settle again.
  for (const copies of others) assert.equal(copies.servable(H, cache.stamp(H)), undefined);
});

test("a purge between the stamp read and the answer leaves no current copy", async () => {
  const cache = sharedCache();
  const copies = outageCopies();
  const before = cache.stamp(H);
  // The answer was fetched while the site was still public; the switch lands right after.
  await withOutageCopy(
    copies,
    H,
    before,
    async () => {
      cache.purge(H);
      return PUBLIC_COPY;
    },
    isOutage,
  );
  await assert.rejects(visit(cache, copies, "down"), Outage);
});

test("no shared stamp (no shared cache, or it can't be read) keeps and serves nothing", async () => {
  const copies = outageCopies();
  // Without a shared cache every read makes a new stamp: no copy ever matches.
  let n = 0;
  const fresh = () => `stamp-${++n}`;
  await withOutageCopy(copies, H, fresh(), async () => PUBLIC_COPY, isOutage);
  await assert.rejects(
    withOutageCopy(
      copies,
      H,
      fresh(),
      async () => {
        throw new Outage("down");
      },
      isOutage,
    ),
    Outage,
  );
  // A stamp that can't be read at all.
  await withOutageCopy(copies, H, null, async () => PUBLIC_COPY, isOutage);
  assert.equal(copies.servable(H, null), undefined);
  await assert.rejects(
    withOutageCopy(
      copies,
      H,
      null,
      async () => {
        throw new Outage("down");
      },
      isOutage,
    ),
    Outage,
  );
});

test("the API saying the host is not live drops the copy at once, whatever the stamp", async () => {
  const cache = sharedCache();
  const copies = outageCopies();
  await visit(cache, copies, "up");
  await assert.rejects(visit(cache, copies, "not-live"), NotLive);
  await assert.rejects(visit(cache, copies, "down"), Outage);
});
