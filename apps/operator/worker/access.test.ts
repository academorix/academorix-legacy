import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";

import worker from "./index.ts";
import { audienceFor, checkAccess, resetAccessKeys, type AccessEnv } from "./access.ts";

/*
 * ACA-2141: the Ops Worker verifies the Cloudflare Access token on every request. The tests sign tokens
 * with a throwaway RSA key and serve its public half as the team's /cdn-cgi/access/certs.
 */

const TEAM = "acme.cloudflareaccess.com";
const AUD = "aud-main-1234";
const AUD_ONLINE = "aud-online-5678";
const NOW = Date.UTC(2026, 10, 24, 12, 0, 0);
const sec = Math.floor(NOW / 1000);

const pair = (await crypto.subtle.generateKey(
  {
    name: "RSASSA-PKCS1-v1_5",
    modulusLength: 2048,
    publicExponent: new Uint8Array([1, 0, 1]),
    hash: "SHA-256",
  },
  true,
  ["sign", "verify"],
)) as CryptoKeyPair;
const other = (await crypto.subtle.generateKey(
  {
    name: "RSASSA-PKCS1-v1_5",
    modulusLength: 2048,
    publicExponent: new Uint8Array([1, 0, 1]),
    hash: "SHA-256",
  },
  true,
  ["sign", "verify"],
)) as CryptoKeyPair;

const enc = (o: unknown) =>
  Buffer.from(typeof o === "string" ? o : JSON.stringify(o)).toString("base64url");

async function sign(
  claims: Record<string, unknown>,
  opts: { kid?: string; alg?: string; key?: CryptoKey } = {},
): Promise<string> {
  const head = enc({ alg: opts.alg ?? "RS256", kid: opts.kid ?? "k1" });
  const body = enc(claims);
  const sig = await crypto.subtle.sign(
    "RSASSA-PKCS1-v1_5",
    opts.key ?? pair.privateKey,
    new TextEncoder().encode(`${head}.${body}`),
  );
  return `${head}.${body}.${Buffer.from(sig).toString("base64url")}`;
}

const good = (over: Record<string, unknown> = {}) => ({
  iss: `https://${TEAM}`,
  aud: [AUD],
  exp: sec + 600,
  email: "ops@example.test",
  ...over,
});

let fetches = 0;
let certsOk = true;
const jwk = await crypto.subtle.exportKey("jwk", pair.publicKey);
const certs = (async (url: string | URL) => {
  fetches++;
  assert.equal(String(url), `https://${TEAM}/cdn-cgi/access/certs`);
  if (!certsOk) return new Response("no", { status: 500 });
  return Response.json({ keys: [{ kid: "k1", kty: "RSA", n: jwk.n, e: jwk.e, alg: "RS256" }] });
}) as unknown as typeof fetch;

const env: AccessEnv = { CF_ACCESS_AUD_OPS: AUD, CF_ACCESS_TEAM_DOMAIN: TEAM };
const req = (token?: string, host = "ops.academorix.com") =>
  new Request(`https://${host}/`, token ? { headers: { "cf-access-jwt-assertion": token } } : {});

beforeEach(() => {
  resetAccessKeys();
  fetches = 0;
  certsOk = true;
});

test("a valid token passes and names the person", async () => {
  const d = await checkAccess(req(await sign(good())), env, certs, NOW);
  assert.deepEqual(d, { ok: true, email: "ops@example.test" });
});

test("ACA-2928 w2: a token that lists groups hands them on (break-glass reads them); one without lists none", async () => {
  const d = await checkAccess(
    req(await sign(good({ groups: ["academorix-ops-break-glass", { id: "g-1", name: "staff" }] }))),
    env,
    certs,
    NOW,
  );
  assert.deepEqual(d, {
    ok: true,
    email: "ops@example.test",
    groups: ["academorix-ops-break-glass", "g-1", "staff"],
  });
  const custom = await checkAccess(
    req(await sign(good({ custom: { groups: ["academorix-ops-break-glass"] } }))),
    env,
    certs,
    NOW,
  );
  assert.deepEqual(custom.ok && custom.groups, ["academorix-ops-break-glass"]);
});

test("no token, a malformed token and a wrong algorithm are refused", async () => {
  assert.deepEqual(await checkAccess(req(), env, certs, NOW), {
    ok: false,
    status: 403,
    reason: "no access token",
  });
  assert.equal((await checkAccess(req("a.b"), env, certs, NOW)).ok, false);
  assert.equal((await checkAccess(req("x.y.z"), env, certs, NOW)).ok, false);
  const none = `${enc({ alg: "none", kid: "k1" })}.${enc(good())}.`;
  assert.equal((await checkAccess(req(none), env, certs, NOW)).ok, false);
  const hs = `${enc({ alg: "HS256", kid: "k1" })}.${enc(good())}.AAAA`;
  assert.equal((await checkAccess(req(hs), env, certs, NOW)).ok, false);
});

test("a token whose header or claims are JSON null, a number or an array answers 403, never an error", async () => {
  const bad = [
    `${enc("null")}.${enc(good())}.AAAA`,
    `${enc({ alg: "RS256", kid: "k1" })}.${enc("null")}.AAAA`,
    `${enc("7")}.${enc(good())}.AAAA`,
    `${enc({ alg: "RS256", kid: "k1" })}.${enc("[1]")}.AAAA`,
  ];
  for (const t of bad) {
    const d = await checkAccess(req(t), env, certs, NOW);
    assert.equal(d.ok, false);
    if (!d.ok) assert.equal(d.status, 403);
  }
});

test("a token signed by another key, with another issuer, audience or time is refused", async () => {
  const reason = async (t: string) => {
    const d = await checkAccess(req(t), env, certs, NOW);
    return d.ok ? "ok" : d.reason;
  };
  assert.equal(await reason(await sign(good(), { key: other.privateKey })), "bad signature");
  assert.equal(
    await reason(await sign(good({ iss: "https://evil.cloudflareaccess.com" }))),
    "wrong issuer",
  );
  assert.equal(await reason(await sign(good({ aud: ["someone-else"] }))), "wrong audience");
  assert.equal(await reason(await sign(good({ aud: "someone-else" }))), "wrong audience");
  assert.equal(await reason(await sign(good({ exp: sec - 3600 }))), "expired");
  assert.equal(await reason(await sign(good({ exp: undefined }))), "expired");
  assert.equal(await reason(await sign(good({ nbf: sec + 3600 }))), "not yet valid");
  assert.equal(await reason(await sign(good(), { kid: "unknown" })), "unknown key");
  // A single string audience and the small clock leeway are accepted.
  assert.equal(await reason(await sign(good({ aud: AUD }))), "ok");
  assert.equal(await reason(await sign(good({ exp: sec - 10 }))), "ok");
});

test("fails closed: missing or malformed settings and unreachable keys answer 503, never a pass", async () => {
  const t = await sign(good());
  for (const bad of [
    {},
    { CF_ACCESS_AUD_OPS: AUD },
    { CF_ACCESS_TEAM_DOMAIN: TEAM },
    { CF_ACCESS_AUD_OPS: " ", CF_ACCESS_TEAM_DOMAIN: TEAM },
    { CF_ACCESS_AUD_OPS: AUD, CF_ACCESS_TEAM_DOMAIN: "evil.example.com" },
    { CF_ACCESS_AUD_OPS: AUD, CF_ACCESS_TEAM_DOMAIN: `https://${TEAM}` },
  ] as AccessEnv[]) {
    const d = await checkAccess(req(t), bad, certs, NOW);
    assert.deepEqual(d, { ok: false, status: 503, reason: "access check not configured" });
  }
  certsOk = false;
  const d = await checkAccess(req(t), env, certs, NOW);
  assert.deepEqual(d, { ok: false, status: 503, reason: "access keys unavailable" });
});

test("ACCESS_MODE off (dev only) skips the check; anything else enforces", async () => {
  assert.equal((await checkAccess(req(), { ...env, ACCESS_MODE: "off" }, certs, NOW)).ok, true);
  assert.equal(
    (await checkAccess(req(), { ...env, ACCESS_MODE: "enforce" }, certs, NOW)).ok,
    false,
  );
  assert.equal((await checkAccess(req(), { ...env, ACCESS_MODE: "bogus" }, certs, NOW)).ok, false);
});

test("the signing keys are cached; an unknown key id refetches at most once a minute", async () => {
  const t = await sign(good());
  await checkAccess(req(t), env, certs, NOW);
  await checkAccess(req(t), env, certs, NOW + 1000);
  assert.equal(fetches, 1);
  const rotated = await sign(good(), { kid: "k2" });
  await checkAccess(req(rotated), env, certs, NOW + 2000); // a refetch inside a minute is held back
  assert.equal(fetches, 1);
  await checkAccess(req(rotated), env, certs, NOW + 70_000); // after a minute it may look again
  assert.equal(fetches, 2);
});

test("each host takes its own audience: academorix.online may have a second application", () => {
  assert.equal(audienceFor("ops.academorix.com", env), AUD);
  assert.equal(audienceFor("ops.academorix.online", env), AUD);
  const two = { ...env, CF_ACCESS_AUD_OPS_ONLINE: AUD_ONLINE };
  assert.equal(audienceFor("ops.academorix.online", two), AUD_ONLINE);
  assert.equal(audienceFor("ops.academorix.com", two), AUD);
});

test("the Worker refuses before it serves a page or touches the API", async () => {
  let assets = 0;
  let upstream = 0;
  const ENV = {
    ...env,
    API_ORIGIN: "https://api.example.test",
    ASSETS: { fetch: async () => (assets++, new Response("page")) },
  };
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async (url: string | URL) => {
    if (String(url).endsWith("/cdn-cgi/access/certs")) return certs(url);
    upstream++;
    return new Response("{}");
  }) as typeof fetch;
  try {
    const page = await worker.fetch(new Request("https://ops.academorix.com/"), ENV);
    assert.equal(page.status, 403);
    assert.equal(page.headers.get("cache-control"), "no-store");
    assert.equal(await page.text(), "Forbidden.");
    const api = await worker.fetch(
      new Request("https://ops.academorix.com/api/support/session"),
      ENV,
    );
    assert.equal(api.status, 403);
    assert.equal(assets + upstream, 0);
    const t = await sign(good({ exp: Math.floor(Date.now() / 1000) + 600 }));
    const ok = await worker.fetch(
      new Request("https://ops.academorix.com/", { headers: { "cf-access-jwt-assertion": t } }),
      ENV,
    );
    assert.equal(ok.status, 200);
    assert.equal(ok.headers.get("referrer-policy"), "no-referrer");
    assert.equal(assets, 1);
    const unset = await worker.fetch(new Request("https://ops.academorix.com/"), {
      ...ENV,
      CF_ACCESS_AUD_OPS: undefined,
    });
    assert.equal(unset.status, 503);
  } finally {
    globalThis.fetch = realFetch;
  }
});

test("a request that passed Access reaches the API with a signed claim for that person (ACA-2141)", async () => {
  const seen: string[] = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async (url: string | URL, init?: RequestInit) => {
    if (String(url).endsWith("/cdn-cgi/access/certs")) return certs(url);
    seen.push(new Headers(init?.headers).get("x-academorix-ops-claim") ?? "");
    return new Response("{}");
  }) as typeof fetch;
  try {
    const t = await sign(good({ exp: Math.floor(Date.now() / 1000) + 600 }));
    const res = await worker.fetch(
      new Request("https://ops.academorix.com/api/support/session", {
        headers: { "cf-access-jwt-assertion": t, "x-academorix-ops-claim": "v1.forged.forged" },
      }),
      {
        ...env,
        API_ORIGIN: "https://api.example.test",
        ASSETS: { fetch: async () => new Response("") },
        OPS_CLAIM_SECRET: "s3cret",
      },
    );
    assert.equal(res.status, 200);
    assert.equal(seen.length, 1);
    const [v, payload] = seen[0]!.split(".");
    assert.equal(v, "v1");
    assert.notEqual(seen[0], "v1.forged.forged");
    const claim = JSON.parse(Buffer.from(payload!, "base64url").toString());
    assert.equal(claim.email, "ops@example.test");
    assert.equal(claim.host, "ops.academorix.com");
  } finally {
    globalThis.fetch = realFetch;
  }
});
