#!/usr/bin/env node
/* Dev tools on staging (CTO ruling 27 Nov): the staging console Worker forwards ONLY /api/dev/* and
 * /api/auth/dev/* to the staging API, with the Cloudflare Access token; nothing else, and never in
 * production (worker/dev-tools-proxy.ts, wrangler.jsonc). */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { afterEach, test } from "node:test";

import {
  cookieForHost,
  devToolsPath,
  devToolsProxy,
  devToolsProxyOn,
} from "../worker/dev-tools-proxy.ts";
import worker from "../worker/index.ts";

const API = "https://staging.api.academorix.com";
const SELF = "https://staging.console.academorix.com";
const JWT = "eyJhbGciOiJSUzI1NiJ9.access.token";

/** A fetch stand-in that records the request and answers `res`. */
function upstream(res) {
  const seen = [];
  const f = async (url, init) => {
    seen.push({ url: String(url), init });
    return typeof res === "function" ? res() : res;
  };
  return { f, seen };
}

const call = (path, init, f, proof) =>
  devToolsProxy(new Request(`${SELF}${path}`, init), new URL(`${SELF}${path}`), API, proof, f);

/** wrangler.jsonc as data: comments (outside strings) and trailing commas removed. */
function wranglerConfig() {
  const src = readFileSync(new URL("../wrangler.jsonc", import.meta.url), "utf8");
  let out = "";
  let quote = false;
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (quote) {
      out += c;
      if (c === "\\") out += src[++i];
      else if (c === '"') quote = false;
    } else if (c === '"') {
      quote = true;
      out += c;
    } else if (c === "/" && src[i + 1] === "/") {
      while (i < src.length && src[i] !== "\n") i++;
      out += "\n";
    } else if (c === "/" && src[i + 1] === "*") {
      i = src.indexOf("*/", i + 2) + 1;
    } else out += c;
  }
  return JSON.parse(out.replace(/,(\s*[}\]])/g, "$1"));
}

test("only the two Dev tools prefixes are forwarded", async () => {
  for (const path of ["/api/dev/demo-accounts", "/api/auth/dev/seed-sign-in"])
    assert.equal(devToolsPath(path), true, path);
  const { f, seen } = upstream(new Response("{}"));
  for (const path of [
    "/",
    "/sign-in",
    "/api",
    "/api/",
    "/api/dev",
    "/api/identity/me",
    "/api/auth/sign-in/email",
    "/api/auth/get-session",
    "/api/auth/console-handoff/redeem",
    "/api/devx/a",
    "/api/auth/devx/a",
    "/dev/demo-accounts",
    "/auth/dev/seed-sign-in",
    "/api/dev/%2e%2e/identity/me",
    "/api/dev/x%2Fy",
    "/api/auth/dev/a%5cb",
  ]) {
    assert.equal(devToolsPath(path), false, path);
    assert.equal(await call(path, undefined, f), null, path);
  }
  // A dot segment is resolved by the URL itself before the prefix is read.
  assert.equal(await call("/api/dev/../identity/me", undefined, f), null);
  assert.equal(seen.length, 0);
});

test("forwards to the API with the prefix removed: Access token, cookies and Origin as sent", async () => {
  const { f, seen } = upstream(new Response("{}", { status: 200 }));
  const res = await call(
    "/api/auth/dev/seed-sign-in?x=1",
    {
      method: "POST",
      headers: {
        origin: SELF,
        cookie: "CF_Authorization=abc; amx_signed_in=1",
        "cf-access-jwt-assertion": JWT,
        "content-type": "application/json",
        referer: `${SELF}/sign-in`,
        "x-forwarded-for": "1.2.3.4",
      },
      body: JSON.stringify({ email: "reem@elite.academy", handoff: true }),
    },
    f,
  );
  assert.equal(res.status, 200);
  assert.equal(seen.length, 1);
  assert.equal(seen[0].url, `${API}/auth/dev/seed-sign-in?x=1`);
  const h = new Headers(seen[0].init.headers);
  assert.equal(h.get("cf-access-jwt-assertion"), JWT);
  assert.equal(h.get("cookie"), "CF_Authorization=abc; amx_signed_in=1");
  assert.equal(h.get("origin"), SELF);
  assert.equal(h.get("referer"), null);
  assert.equal(h.get("x-forwarded-for"), null);
  assert.equal(seen[0].init.method, "POST");
  assert.equal(seen[0].init.redirect, "manual");
  assert.equal(
    new TextDecoder().decode(seen[0].init.body),
    JSON.stringify({ email: "reem@elite.academy", handoff: true }),
  );

  const list = upstream(new Response('{"accounts":[]}'));
  await call("/api/dev/demo-accounts", { headers: { "cf-access-jwt-assertion": JWT } }, list.f);
  assert.equal(list.seen[0].url, `${API}/dev/demo-accounts`);
  assert.equal(new Headers(list.seen[0].init.headers).get("cf-access-jwt-assertion"), JWT);
  assert.equal(list.seen[0].init.body, null);
});

test("a write from another origin, or a WebSocket, never reaches the API", async () => {
  const { f, seen } = upstream(new Response("{}"));
  const cross = await call(
    "/api/auth/dev/seed-sign-in",
    { method: "POST", headers: { origin: "https://evil.example" }, body: "{}" },
    f,
  );
  assert.equal(cross.status, 403);
  const ws = await call("/api/dev/x", { headers: { upgrade: "websocket" } }, f);
  assert.equal(ws.status, 400);
  assert.equal(seen.length, 0);
});

test("Set-Cookie: kept when its Domain covers this host, a host-only API cookie dropped; no bearer", async () => {
  const headers = new Headers({ "set-auth-token": "secret-token" });
  headers.append("set-cookie", "a=1; Path=/; Secure; HttpOnly");
  headers.append("set-cookie", "b=2; Path=/; Domain=academorix.com; Secure");
  headers.append("set-cookie", "c=3; Path=/; Domain=other.example; Secure");
  headers.append("set-cookie", "d=4; Path=/; domain=.staging.console.academorix.com");
  const { f } = upstream(new Response("{}", { headers }));
  const res = await call("/api/auth/dev/seed-sign-in", { method: "POST", body: "{}" }, f);
  assert.deepEqual(res.headers.getSetCookie(), [
    "b=2; Path=/; Domain=academorix.com; Secure",
    "d=4; Path=/; domain=.staging.console.academorix.com",
  ]);
  assert.equal(res.headers.get("set-auth-token"), null);

  assert.equal(cookieForHost("s=1; Path=/", "app.academorix.online"), null);
  assert.equal(
    cookieForHost("s=1; Domain=academorix.online; Path=/", "app.academorix.online"),
    "s=1; Domain=academorix.online; Path=/",
  );
  assert.equal(cookieForHost("s=1; Domain=evilacademorix.online", "app.academorix.online"), null);
  assert.equal(cookieForHost("s=1; Domain=", "app.academorix.online"), null);
});

test("on only with DEV_TOOLS_PROXY=on and never towards the production API", () => {
  assert.equal(devToolsProxyOn("on", API), true);
  assert.equal(devToolsProxyOn("on", "https://api.academorix.online"), true);
  for (const origin of ["https://api.academorix.com", "https://api.academorix.com/", "", undefined])
    assert.equal(devToolsProxyOn("on", origin), false, String(origin));
  for (const v of [undefined, "", "1", "true", "same-origin", "ON"])
    assert.equal(devToolsProxyOn(v, API), false, String(v));
});

test("wrangler.jsonc: staging forwards Dev tools; production and dev/preview don't set it", () => {
  const config = wranglerConfig();
  assert.equal(config.vars.DEV_TOOLS_PROXY, undefined, "production must have no Dev tools proxy");
  assert.equal(config.vars.API_PROXY, undefined);
  assert.equal(config.env.staging.vars.DEV_TOOLS_PROXY, "on");
  assert.equal(config.env.staging.vars.API_ORIGIN, API);
  assert.equal(config.env["staging-aws"].vars.DEV_TOOLS_PROXY, "on");
  // Dev and previews keep their whole same-origin /api (same-origin-api.ts) instead.
  for (const name of ["dev", "preview"]) {
    assert.equal(config.env[name].vars.DEV_TOOLS_PROXY, undefined, name);
    assert.equal(config.env[name].vars.API_PROXY, "same-origin", name);
  }
});

// --- the Worker as deployed: production vs staging --------------------------------------------

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});

/** The Worker's answer for `url` under `vars`, with what reached the API and the assets. */
async function viaWorker(url, vars, init) {
  const api = upstream(new Response('{"accounts":[]}', { status: 200 }));
  globalThis.fetch = api.f;
  const assets = [];
  const env = {
    ...vars,
    ASSETS: {
      fetch: async (req) => {
        assets.push(req.url);
        return new Response("spa", { headers: { "content-type": "text/plain" } });
      },
    },
  };
  const res = await worker.fetch(new Request(url, init), env);
  return { res, api: api.seen, assets };
}

test("production: /api/dev/* and /api/auth/dev/* are not forwarded anywhere", async () => {
  const { vars } = wranglerConfig();
  for (const path of ["/api/dev/demo-accounts", "/api/auth/dev/seed-sign-in"]) {
    const { res, api, assets } = await viaWorker(`https://console.academorix.com${path}`, vars, {
      headers: { "cf-access-jwt-assertion": JWT },
    });
    assert.equal(api.length, 0, path);
    assert.equal(assets.length, 1, path);
    assert.equal(await res.text(), "spa");
  }
});

test("staging: Dev tools' paths reach the staging API; any other /api path stays the SPA", async () => {
  const vars = wranglerConfig().env.staging.vars;
  const dev = await viaWorker(`${SELF}/api/dev/demo-accounts`, vars, {
    headers: { "cf-access-jwt-assertion": JWT },
  });
  assert.equal(dev.res.status, 200);
  assert.deepEqual(
    dev.api.map((r) => r.url),
    [`${API}/dev/demo-accounts`],
  );
  assert.equal(new Headers(dev.api[0].init.headers).get("cf-access-jwt-assertion"), JWT);
  assert.equal(dev.res.headers.get("x-academorix-app"), "console");

  const other = await viaWorker(`${SELF}/api/identity/me`, vars);
  assert.equal(other.api.length, 0);
  assert.equal(other.assets.length, 1);
});
