#!/usr/bin/env node
/* Dev tools on staging (CTO ruling 27 Nov): the staging console Worker forwards ONLY /api/dev/* and
 * /api/auth/dev/* to the staging API, with the Cloudflare Access token; nothing else, and never in
 * production (src/worker/dev-tools-proxy.ts, wrangler.jsonc). The Worker verifies that token itself
 * first (src/worker/access-jwt.ts) and refuses with 404 `not_found` when it can't; tokens here are
 * signed with a key made in the test (access-jwt-fixture.mjs). The Access AUD is never in
 * wrangler.jsonc: the deploy passes it from Infisical /ci (packages/academorix/cli/src/core/scripts/deploy/deploy-frontends.sh). */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, test } from "node:test";

import { resetAccessKeys } from "../../src/worker/access-jwt.ts";
import {
  cookieForHost,
  devToolsPath,
  devToolsProxy,
  devToolsProxyOn,
} from "../../src/worker/dev-tools-proxy.ts";
import worker from "../../src/worker/index.ts";
import {
  ACCESS,
  AUD,
  claims,
  jwks,
  otherPair,
  sign,
  TEAM_DOMAIN,
  validToken,
} from "../access-jwt-fixture.mjs";

const API = "https://staging.api.academorix.com";
const SELF = "https://staging.console.academorix.com";
/** The Access team of staging's Dev tools routes (wrangler.jsonc env.staging, CTO 27 Nov). */
const STAGING_TEAM = "academorix.cloudflareaccess.com";
/**
 * Stands in for the AUD tag the deploy passes from Infisical /ci (`--var CF_ACCESS_AUD:…`); the
 * real tag is never in the repository's Worker config, so the tests use their own.
 */
const DEPLOYED_AUD = "a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d7e8f90";
/** Another Access app's tag (a token for it must never pass staging's check). */
const OTHER_APP_AUD = "fedcba9876543210fedcba9876543210fedcba9876543210fedcba9876543210";
const JWT = await validToken();

beforeEach(() => resetAccessKeys());

/**
 * A fetch stand-in that records the request and answers `res`. A team's key endpoint answers the
 * test key set and is not recorded (`certs` counts those).
 */
function upstream(res) {
  const seen = [];
  const certs = [];
  const f = async (url, init) => {
    if (String(url).endsWith("/cdn-cgi/access/certs")) {
      certs.push(String(url));
      return Response.json(jwks());
    }
    seen.push({ url: String(url), init });
    return typeof res === "function" ? res() : res;
  };
  return { f, seen, certs };
}

const call = (path, init, f, proof, access = ACCESS) =>
  devToolsProxy(
    new Request(`${SELF}${path}`, init),
    new URL(`${SELF}${path}`),
    API,
    proof,
    f,
    access,
  );

/** wrangler.jsonc as data: comments (outside strings) and trailing commas removed. */
function wranglerConfig() {
  const src = readFileSync(new URL("../../wrangler.jsonc", import.meta.url), "utf8");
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
    assert.equal(await call(path, { headers: { "cf-access-jwt-assertion": JWT } }, f), null, path);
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
  // The verified token is still passed on, unchanged: the API checks it again.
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

test("no valid Access token: 404 not_found, and nothing reaches the API", async () => {
  const now = Math.floor(Date.now() / 1000);
  const cases = [
    ["missing", undefined],
    ["garbage", "eyJhbGciOiJSUzI1NiJ9.access.token"],
    ["expired", await sign(claims(now, { exp: now - 3600 }))],
    ["wrong aud", await sign(claims(now, { aud: [DEPLOYED_AUD] }))],
    ["wrong iss", await sign(claims(now, { iss: `https://${STAGING_TEAM}` }))],
    ["another key", await sign(claims(now), { key: otherPair.privateKey })],
    ["unknown kid", await sign(claims(now), { kid: "k9" })],
  ];
  for (const [label, token] of cases)
    for (const [path, method] of [
      ["/api/dev/demo-accounts", "GET"],
      ["/api/auth/dev/seed-sign-in", "POST"],
    ]) {
      const { f, seen } = upstream(new Response("{}"));
      const res = await call(
        path,
        {
          method,
          headers: { origin: SELF, ...(token ? { "cf-access-jwt-assertion": token } : {}) },
          ...(method === "POST" ? { body: "{}" } : {}),
        },
        f,
      );
      assert.equal(res.status, 404, `${label} ${path}`);
      assert.deepEqual(await res.json(), {
        code: "not_found",
        message: "not found",
        details: null,
      });
      assert.equal(res.headers.get("cache-control"), "no-store");
      assert.equal(seen.length, 0, `${label} ${path}`);
    }
});

test("Access config missing or the team's keys unreachable: 404, never forwarded", async () => {
  for (const access of [
    {},
    { teamDomain: TEAM_DOMAIN },
    { aud: AUD },
    { teamDomain: TEAM_DOMAIN, aud: "" },
    { teamDomain: TEAM_DOMAIN, aud: "__unset__" },
    undefined,
  ]) {
    const { f, seen, certs } = upstream(new Response("{}"));
    const res = await devToolsProxy(
      new Request(`${SELF}/api/dev/demo-accounts`, {
        headers: { "cf-access-jwt-assertion": JWT },
      }),
      new URL(`${SELF}/api/dev/demo-accounts`),
      API,
      undefined,
      f,
      access,
    );
    assert.equal(res.status, 404, JSON.stringify(access));
    assert.equal(seen.length + certs.length, 0);
  }
  resetAccessKeys();
  const seen = [];
  const down = async (url, init) => {
    if (String(url).endsWith("/cdn-cgi/access/certs")) throw new TypeError("network down");
    seen.push({ url: String(url), init });
    return new Response("{}");
  };
  const res = await call(
    "/api/dev/demo-accounts",
    { headers: { "cf-access-jwt-assertion": JWT } },
    down,
  );
  assert.equal(res.status, 404);
  assert.equal(seen.length, 0);
});

test("a write from another origin, or a WebSocket, never reaches the API", async () => {
  const { f, seen } = upstream(new Response("{}"));
  const cross = await call(
    "/api/auth/dev/seed-sign-in",
    {
      method: "POST",
      headers: { origin: "https://evil.example", "cf-access-jwt-assertion": JWT },
      body: "{}",
    },
    f,
  );
  assert.equal(cross.status, 403);
  const ws = await call(
    "/api/dev/x",
    { headers: { upgrade: "websocket", "cf-access-jwt-assertion": JWT } },
    f,
  );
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
  const res = await call(
    "/api/auth/dev/seed-sign-in",
    { method: "POST", headers: { "cf-access-jwt-assertion": JWT }, body: "{}" },
    f,
  );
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
  assert.equal(config.vars.CF_ACCESS_TEAM_DOMAIN, undefined);
  assert.equal(config.env.staging.vars.DEV_TOOLS_PROXY, "on");
  assert.equal(config.env.staging.vars.API_ORIGIN, API);
  // The Worker's own Access check: the team of staging's Dev tools routes (CTO, 27 Nov).
  assert.equal(config.env.staging.vars.CF_ACCESS_TEAM_DOMAIN, STAGING_TEAM);
  assert.equal(config.env["staging-aws"].vars.DEV_TOOLS_PROXY, "on");
  // Dev and previews keep their whole same-origin /api (same-origin-api.ts) instead.
  for (const name of ["dev", "preview"]) {
    assert.equal(config.env[name].vars.DEV_TOOLS_PROXY, undefined, name);
    assert.equal(config.env[name].vars.API_PROXY, "same-origin", name);
  }
});

test("wrangler.jsonc sets CF_ACCESS_AUD nowhere: the deploy passes it from Infisical /ci", () => {
  const config = wranglerConfig();
  assert.equal(Object.hasOwn(config.vars, "CF_ACCESS_AUD"), false, "top level (production)");
  for (const [name, env] of Object.entries(config.env))
    assert.equal(Object.hasOwn(env.vars ?? {}, "CF_ACCESS_AUD"), false, name);
  // Nor anywhere else in the file (a comment may name the var, never with a value).
  const src = readFileSync(new URL("../../wrangler.jsonc", import.meta.url), "utf8");
  assert.doesNotMatch(src, /"CF_ACCESS_AUD"\s*:/);
  assert.doesNotMatch(src, /\b[a-f0-9]{64}\b/, "no AUD tag in the Worker config");
});

test("deploy-frontends.sh: the console's CF_ACCESS_AUD comes from /ci, on staging only", () => {
  const script = readFileSync(
    new URL(
      "../../../../../packages/academorix/cli/src/core/scripts/deploy/deploy-frontends.sh",
      import.meta.url,
    ),
    "utf8",
  );
  // An optional /ci key on staging only, so --ensure-keys creates it as __unset__ like the others.
  assert.match(script, /^PLACEHOLDER=__unset__ /m);
  assert.match(
    script,
    /^if \[\[ \$env_name == staging \]\]; then OPTIONAL_KEYS\+=\(CF_ACCESS_AUD\); fi$/m,
  );
  // Passed to wrangler with --var, only when real, from the injected value; never a literal.
  assert.match(script, /exec "\$@" --var "CF_ACCESS_AUD:\$aud"/);
  assert.match(script, /\[ "\$aud" != '"\$PLACEHOLDER"' \]/);
  assert.match(script, /if \[\[ \$env_name != staging \]\]; then vault "\$@"; return; fi/);
  assert.match(script, /with_access_aud pnpm exec wrangler deploy /);
  assert.doesNotMatch(script, /\b[a-f0-9]{64}\b/, "no AUD tag in the deploy script");
  // CI hands the GitHub Environment's CF_ACCESS_AUD (synced from Infisical /ci) to the script.
  const workflow = readFileSync(
    new URL("../../../../../.github/workflows/frontends.yml", import.meta.url),
    "utf8",
  );
  assert.match(workflow, /^\s+CF_ACCESS_AUD: \$\{\{ secrets\.CF_ACCESS_AUD \}\}$/m);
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
  return { res, api: api.seen, certs: api.certs, assets };
}

/** A token as staging's Access app issues it, signed with the test key the stand-in publishes. */
const stagingToken = () => {
  const now = Math.floor(Date.now() / 1000);
  return sign(claims(now, { iss: `https://${STAGING_TEAM}`, aud: [DEPLOYED_AUD] }));
};

/** env.staging's vars as deployed: wrangler.jsonc plus the deploy's `--var CF_ACCESS_AUD:…`. */
const deployedStagingVars = () => ({
  ...wranglerConfig().env.staging.vars,
  CF_ACCESS_AUD: DEPLOYED_AUD,
});

test("production: /api/dev/* and /api/auth/dev/* are not forwarded anywhere", async () => {
  const { vars } = wranglerConfig();
  const token = await stagingToken();
  for (const path of ["/api/dev/demo-accounts", "/api/auth/dev/seed-sign-in"]) {
    const { res, api, certs, assets } = await viaWorker(
      `https://console.academorix.com${path}`,
      vars,
      { headers: { "cf-access-jwt-assertion": token } },
    );
    assert.equal(api.length, 0, path);
    assert.equal(certs.length, 0, path);
    assert.equal(assets.length, 1, path);
    assert.equal(await res.text(), "spa");
  }
});

test("staging: Dev tools' paths reach the staging API with a valid token; any other /api path stays the SPA", async () => {
  const vars = deployedStagingVars();
  const token = await stagingToken();
  const dev = await viaWorker(`${SELF}/api/dev/demo-accounts`, vars, {
    headers: { "cf-access-jwt-assertion": token },
  });
  assert.equal(dev.res.status, 200);
  assert.deepEqual(
    dev.api.map((r) => r.url),
    [`${API}/dev/demo-accounts`],
  );
  assert.deepEqual(dev.certs, [`https://${STAGING_TEAM}/cdn-cgi/access/certs`]);
  assert.equal(new Headers(dev.api[0].init.headers).get("cf-access-jwt-assertion"), token);
  assert.equal(dev.res.headers.get("x-academorix-app"), "console");

  const other = await viaWorker(`${SELF}/api/identity/me`, vars);
  assert.equal(other.api.length, 0);
  assert.equal(other.assets.length, 1);
});

test("staging: no token, another app's token or a missing AUD var is refused at the Worker", async () => {
  const vars = deployedStagingVars();
  const now = Math.floor(Date.now() / 1000);
  const other = await sign(claims(now, { iss: `https://${STAGING_TEAM}`, aud: [OTHER_APP_AUD] }));
  const token = { "cf-access-jwt-assertion": await stagingToken() };
  for (const [label, v, headers] of [
    ["no token", vars, {}],
    ["another app's token", vars, { "cf-access-jwt-assertion": other }],
    ["test team's token", vars, { "cf-access-jwt-assertion": JWT }],
    // Deployed without the --var (CF_ACCESS_AUD not in Infisical): wrangler.jsonc alone.
    ["AUD missing", wranglerConfig().env.staging.vars, token],
    ["AUD undefined", { ...vars, CF_ACCESS_AUD: undefined }, token],
    ["AUD empty", { ...vars, CF_ACCESS_AUD: "" }, token],
    ["AUD the __unset__ placeholder", { ...vars, CF_ACCESS_AUD: "__unset__" }, token],
  ]) {
    const { res, api, certs, assets } = await viaWorker(`${SELF}/api/dev/demo-accounts`, v, {
      headers,
    });
    assert.equal(res.status, 404, label);
    assert.equal(api.length, 0, label);
    if (label.startsWith("AUD ")) assert.equal(certs.length, 0, label);
    assert.equal(assets.length, 0, label);
    assert.equal(res.headers.get("x-academorix-app"), "console", label);
  }
});

test("staging-aws: proxy on but no AUD configured, so even a staging token is refused", async () => {
  const vars = wranglerConfig().env["staging-aws"].vars;
  const { res, api, certs } = await viaWorker(
    "https://console.academorix.online/api/dev/demo-accounts",
    vars,
    { headers: { "cf-access-jwt-assertion": await stagingToken() } },
  );
  assert.equal(res.status, 404);
  assert.equal(api.length, 0);
  assert.equal(certs.length, 0);
});
