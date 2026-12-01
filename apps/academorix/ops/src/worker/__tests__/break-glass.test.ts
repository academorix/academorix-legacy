import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";

import { resetAccessKeys } from "../access.ts";
import {
  apiHealthy,
  BREAK_GLASS_PATH,
  BREAK_GLASS_TEAM,
  breakGlassAud,
  checkBreakGlass,
} from "../break-glass.ts";
import worker from "../index.ts";
import { MAINTENANCE_KEYS, type MaintenanceKv } from "../maintenance.ts";

/*
 * ACA-2928 w2c: break-glass is its own Cloudflare Access application on its own path. The Worker verifies
 * the token against the Academorix team's certs and the application's AUD (BREAK_GLASS_ACCESS_AUD);
 * empty AUD = off. The tests sign tokens with a throwaway local RSA key and serve its public half as the
 * team's certs: never a real certificate.
 */

const BG_AUD = "aud-break-glass-0001";
const OPS_AUD = "aud-ops-main-0002";
const OPS_TEAM = "acme.cloudflareaccess.com";
const NOW = Date.UTC(2026, 10, 30, 22, 0, 0);
const sec = Math.floor(NOW / 1000);
const H = 3600_000;
const iso = (ms: number) => new Date(ms).toISOString();
const OPS = "op@academorix.com";

const keyPair = () =>
  crypto.subtle.generateKey(
    {
      name: "RSASSA-PKCS1-v1_5",
      modulusLength: 2048,
      publicExponent: new Uint8Array([1, 0, 1]),
      hash: "SHA-256",
    },
    true,
    ["sign", "verify"],
  ) as Promise<CryptoKeyPair>;
const pair = await keyPair();
const other = await keyPair();
const jwk = await crypto.subtle.exportKey("jwk", pair.publicKey);

const enc = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64url");
async function sign(
  claims: Record<string, unknown>,
  opts: { kid?: string; key?: CryptoKey } = {},
): Promise<string> {
  const head = enc({ alg: "RS256", kid: opts.kid ?? "bg-1" });
  const body = enc(claims);
  const sig = await crypto.subtle.sign(
    "RSASSA-PKCS1-v1_5",
    opts.key ?? pair.privateKey,
    new TextEncoder().encode(`${head}.${body}`),
  );
  return `${head}.${body}.${Buffer.from(sig).toString("base64url")}`;
}

const good = (over: Record<string, unknown> = {}) => ({
  iss: `https://${BREAK_GLASS_TEAM}`,
  aud: [BG_AUD],
  iat: sec - 60,
  exp: sec + 600,
  email: OPS,
  ...over,
});

/** The team's certs (and, for the Worker tests, the API health and the Ops team's certs). */
let certFetches: string[] = [];
let certsOk = true;
let health = 503;
const net = (async (url: string | URL) => {
  const u = String(url);
  if (u.endsWith("/cdn-cgi/access/certs")) {
    certFetches.push(u);
    if (!certsOk) return new Response("no", { status: 500 });
    return Response.json({ keys: [{ kid: "bg-1", kty: "RSA", n: jwk.n, e: jwk.e, alg: "RS256" }] });
  }
  if (u.endsWith("/health")) return new Response("", { status: health });
  throw new Error(`unexpected fetch ${u}`);
}) as unknown as typeof fetch;

const env = { BREAK_GLASS_ACCESS_AUD: BG_AUD };
const req = (token?: string, method = "GET", body?: unknown) =>
  new Request(`https://staging.ops.academorix.com${BREAK_GLASS_PATH}`, {
    method,
    headers: {
      ...(token ? { "cf-access-jwt-assertion": token } : {}),
      ...(body ? { "content-type": "application/json" } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });

beforeEach(() => {
  resetAccessKeys();
  certFetches = [];
  certsOk = true;
  health = 503;
});

test("the AUD is configuration: empty or unset means break-glass is off (503), without fetching keys", async () => {
  assert.equal(breakGlassAud({}), null);
  assert.equal(breakGlassAud({ BREAK_GLASS_ACCESS_AUD: "  " }), null);
  assert.equal(breakGlassAud({ BREAK_GLASS_ACCESS_AUD: ` ${BG_AUD} ` }), BG_AUD);
  for (const e of [{}, { BREAK_GLASS_ACCESS_AUD: "" }, { BREAK_GLASS_ACCESS_AUD: " " }]) {
    assert.deepEqual(await checkBreakGlass(req(await sign(good())), e, net, NOW), {
      ok: false,
      status: 503,
      code: "maintenance_break_glass_not_configured",
    });
  }
  assert.equal(certFetches.length, 0);
});

test("a valid token with the break-glass AUD is allowed, verified against the Academorix team's certs", async () => {
  assert.deepEqual(await checkBreakGlass(req(await sign(good())), env, net, NOW), {
    ok: true,
    identity: { email: OPS },
  });
  assert.deepEqual(certFetches, ["https://academorix.cloudflareaccess.com/cdn-cgi/access/certs"]);
  // A string `aud` works too; the keys are cached (one fetch).
  assert.equal(
    (await checkBreakGlass(req(await sign(good({ aud: BG_AUD }))), env, net, NOW)).ok,
    true,
  );
  assert.equal(certFetches.length, 1);
});

test("wrong AUD, expired, bad signature, unknown kid, wrong issuer, bad iat, no email or no token: 403", async () => {
  const refused = { ok: false, status: 403, code: "maintenance_break_glass_access_refused" };
  const cases: [string, string | undefined][] = [
    ["the Ops application's AUD", await sign(good({ aud: [OPS_AUD] }))],
    ["no AUD", await sign(good({ aud: undefined }))],
    ["expired", await sign(good({ exp: sec - 120 }))],
    ["no expiry", await sign(good({ exp: undefined }))],
    ["bad signature", await sign(good(), { key: other.privateKey })],
    ["unknown kid", await sign(good(), { kid: "not-a-key" })],
    ["wrong issuer (the Ops team)", await sign(good({ iss: `https://${OPS_TEAM}` }))],
    ["issued in the future", await sign(good({ iat: sec + 600 }))],
    ["no issued-at", await sign(good({ iat: undefined }))],
    ["no email", await sign(good({ email: undefined }))],
    ["blank email", await sign(good({ email: "  " }))],
    ["malformed", "not.a.jwt"],
    ["missing", undefined],
  ];
  for (const [name, token] of cases)
    assert.deepEqual(await checkBreakGlass(req(token), env, net, NOW), refused, name);
});

test("the team's certs cannot be fetched: 503 (fail closed), never allowed", async () => {
  certsOk = false;
  assert.deepEqual(await checkBreakGlass(req(await sign(good())), env, net, NOW), {
    ok: false,
    status: 503,
    code: "maintenance_break_glass_access_unavailable",
  });
});

test("the API health probe: a 2xx is healthy; no answer, a timeout or any other status is not", async () => {
  const seen: string[] = [];
  const at = (status: number | "throw") =>
    (async (url: string | URL) => {
      seen.push(String(url));
      if (status === "throw") throw new TypeError("fetch failed");
      return new Response("", { status });
    }) as unknown as typeof fetch;
  assert.equal(await apiHealthy("https://staging.api.academorix.com", at(200)), true);
  assert.equal(seen[0], "https://staging.api.academorix.com/health");
  for (const s of [500, 502, 503, 504, "throw"] as const)
    assert.equal(await apiHealthy("https://staging.api.academorix.com", at(s)), false, String(s));
});

/* The Worker: the path is routed before the Ops check and never falls back to it. */

function memoryKv() {
  const data = new Map<string, string>();
  const kv: MaintenanceKv & { data: Map<string, string> } = {
    data,
    async get(key) {
      return data.get(key) ?? null;
    },
    async put(key, value) {
      data.set(key, value);
    },
    async delete(key) {
      data.delete(key);
    },
    async list({ prefix }) {
      return {
        keys: [...data.keys()].filter((k) => k.startsWith(prefix)).map((name) => ({ name })),
      };
    },
  };
  return kv;
}

const realFetch = globalThis.fetch;
const realNow = Date.now;
afterEach(() => {
  globalThis.fetch = realFetch;
  Date.now = realNow;
});

function workerEnv(over: Record<string, unknown> = {}) {
  return {
    ACCESS_MODE: "enforce",
    CF_ACCESS_AUD_OPS: OPS_AUD,
    CF_ACCESS_TEAM_DOMAIN: BREAK_GLASS_TEAM,
    OPS_CLAIM_SECRET: "test-only-claim-secret",
    API_ORIGIN: "https://staging.api.academorix.com",
    BREAK_GLASS_ACCESS_AUD: BG_AUD,
    MAINTENANCE: memoryKv(),
    ASSETS: { fetch: async () => new Response("spa") },
    ...over,
  } as Parameters<typeof worker.fetch>[1] & { MAINTENANCE: ReturnType<typeof memoryKv> };
}

const on = { on: true, until: iso(NOW + H), reason: "API is down, holding the console" };
const codeOf = async (res: Response) =>
  ((await res.json()) as { details: { code: string } }).details.code;

test("Worker: a valid break-glass token turns maintenance ON while the API is away", async () => {
  globalThis.fetch = net;
  Date.now = () => NOW;
  const e = workerEnv();
  const res = await worker.fetch(req(await sign(good()), "POST", on), e);
  assert.equal(res.status, 200);
  const record = JSON.parse(e.MAINTENANCE.data.get(MAINTENANCE_KEYS.manual)!);
  assert.deepEqual([record.by, record.audited], [OPS, false]);
  // GET: the owner's sign-in check names who the application let in.
  const view = (await (await worker.fetch(req(await sign(good())), e)).json()) as {
    on: boolean;
    breakGlass: { email: string };
  };
  assert.deepEqual([view.on, view.breakGlass.email], [true, OPS]);
});

test("Worker: AUD empty answers 503 not configured; a bad token 403; nothing is written", async () => {
  globalThis.fetch = net;
  Date.now = () => NOW;
  const off = workerEnv({ BREAK_GLASS_ACCESS_AUD: "" });
  const r1 = await worker.fetch(req(await sign(good()), "POST", on), off);
  assert.equal(r1.status, 503);
  assert.equal(await codeOf(r1), "maintenance_break_glass_not_configured");
  assert.equal(r1.headers.get("cache-control"), "no-store");
  assert.equal(off.MAINTENANCE.data.size, 0);
  const e = workerEnv();
  // The Ops application's token (Ops AUD) does not open break-glass: no fallback to the Ops check.
  const r2 = await worker.fetch(req(await sign(good({ aud: [OPS_AUD] })), "POST", on), e);
  assert.equal(r2.status, 403);
  assert.equal(await codeOf(r2), "maintenance_break_glass_access_refused");
  const r3 = await worker.fetch(req(undefined, "POST", on), e);
  assert.equal(r3.status, 403);
  assert.equal(e.MAINTENANCE.data.size, 0);
});

test("Worker: the break-glass token does not open the rest of Ops", async () => {
  globalThis.fetch = net;
  Date.now = () => NOW;
  const res = await worker.fetch(
    new Request("https://staging.ops.academorix.com/ops-maintenance", {
      method: "POST",
      headers: {
        "cf-access-jwt-assertion": await sign(good()),
        "content-type": "application/json",
      },
      body: JSON.stringify(on),
    }),
    workerEnv(),
  );
  assert.equal(res.status, 403);
});

test("Worker: OFF through break-glass is refused, with or without the API", async () => {
  globalThis.fetch = net;
  Date.now = () => NOW;
  for (const h of [503, 200]) {
    health = h;
    const e = workerEnv();
    const res = await worker.fetch(
      req(await sign(good()), "POST", { on: false, reason: "Upgrade finished early" }),
      e,
    );
    assert.equal(res.status, 503);
    assert.equal(await codeOf(res), "maintenance_off_needs_the_api");
  }
});
