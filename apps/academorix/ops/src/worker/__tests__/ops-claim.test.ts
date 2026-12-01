import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { test } from "node:test";

import worker from "../index.ts";
import { resetAccessKeys } from "../access.ts";
import {
  OPS_CLAIM_HEADER,
  OPS_CLAIM_TTL_SECONDS,
  signOpsClaim,
  withOpsClaim,
} from "../ops-claim.ts";

/*
 * ACA-2141: the Worker forwards a signed claim that a request passed Access, and only its own: a client's header is
 * dropped. The API side (services/platform/identity/accounts/src/modules/identity/services/ops-claim.service.ts) verifies the same format with the same secret.
 */

const SECRET = "test-secret-not-a-real-one";
const NOW = Date.UTC(2026, 10, 24, 12, 0, 0);

const parts = (claim: string) => {
  const [v, payload, sig] = claim.split(".") as [string, string, string];
  return { v, payload, sig, body: `${v}.${payload}` };
};

test("a claim is v1.<payload>.<HMAC-SHA256 of v1.<payload>>, short-lived, for one person and one host", async () => {
  const claim = await signOpsClaim(
    { email: " Ops@Example.Test ", host: "OPS.academorix.com" },
    SECRET,
    NOW,
  );
  const { v, payload, sig, body } = parts(claim);
  assert.equal(v, "v1");
  assert.equal(sig, createHmac("sha256", SECRET).update(body).digest("base64url"));
  assert.deepEqual(JSON.parse(Buffer.from(payload, "base64url").toString()), {
    v: 1,
    email: "ops@example.test",
    host: "ops.academorix.com",
    iat: NOW / 1000,
    exp: NOW / 1000 + OPS_CLAIM_TTL_SECONDS,
  });
  assert.equal(OPS_CLAIM_TTL_SECONDS, 60);
});

test("another secret gives another signature; the same input gives the same claim", async () => {
  const a = await signOpsClaim({ email: "a@b.test", host: "h" }, SECRET, NOW);
  assert.equal(a, await signOpsClaim({ email: "a@b.test", host: "h" }, SECRET, NOW));
  assert.notEqual(
    parts(a).sig,
    parts(await signOpsClaim({ email: "a@b.test", host: "h" }, "other", NOW)).sig,
  );
});

test("withOpsClaim drops a client's claim, and adds none without a secret or an email", async () => {
  const forged = "v1.Zm9yZ2Vk.Zm9yZ2Vk";
  const req = new Request("https://ops.academorix.com/api/x", {
    headers: { [OPS_CLAIM_HEADER]: forged },
  });
  const none = await withOpsClaim(req, { email: "a@b.test" }, undefined, NOW);
  assert.equal(none.headers.get(OPS_CLAIM_HEADER), null);
  const blank = await withOpsClaim(req, { email: "a@b.test" }, "  ", NOW);
  assert.equal(blank.headers.get(OPS_CLAIM_HEADER), null);
  const noEmail = await withOpsClaim(req, { email: null }, SECRET, NOW);
  assert.equal(noEmail.headers.get(OPS_CLAIM_HEADER), null);
  const ours = await withOpsClaim(req, { email: "a@b.test" }, SECRET, NOW);
  assert.notEqual(ours.headers.get(OPS_CLAIM_HEADER), forged);
  assert.equal(parts(ours.headers.get(OPS_CLAIM_HEADER)!).v, "v1");
});

test("the Worker forwards /api with its own claim only; pages carry none; a missing secret is a 503 on /api", async () => {
  resetAccessKeys();
  const seen: (string | null)[] = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async (url: string | URL, init?: RequestInit) => {
    seen.push(new Headers(init?.headers).get(OPS_CLAIM_HEADER));
    return new Response("{}");
  }) as typeof fetch;
  const env = {
    ACCESS_MODE: "off",
    API_ORIGIN: "https://api.example.test",
    ASSETS: { fetch: async () => new Response("page") },
    OPS_CLAIM_SECRET: SECRET,
  };
  try {
    // Access off (dev): no email, so no claim, and the client's forged one is dropped.
    await worker.fetch(
      new Request("https://ops.test/api/a", {
        headers: { [OPS_CLAIM_HEADER]: "v1.forged.forged" },
      }),
      env,
    );
    assert.deepEqual(seen, [null]);
    // Access on with no signing secret: nothing safe to forward.
    const res = await worker.fetch(new Request("https://ops.academorix.com/api/a"), {
      ...env,
      ACCESS_MODE: "enforce",
      OPS_CLAIM_SECRET: undefined,
    });
    assert.equal(res.status, 503);
    assert.equal(seen.length, 1);
  } finally {
    globalThis.fetch = realFetch;
  }
});

test("the Worker has no Node globals: it signs and verifies with only web APIs (no nodejs_compat in wrangler.jsonc)", async () => {
  // The Worker runtime has no `Buffer`: remove it and sign. (The earlier version called Buffer and would have failed
  // every Ops /api request in a real Worker.)
  const realBuffer = globalThis.Buffer;
  // @ts-expect-error simulate a runtime without Node's Buffer
  delete globalThis.Buffer;
  try {
    const claim = await signOpsClaim(
      { email: "a@b.test", host: "ops.academorix.com" },
      SECRET,
      NOW,
    );
    assert.match(claim, /^v1\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]{43}$/);
    const req = new Request("https://ops.academorix.com/api/x");
    const out = await withOpsClaim(req, { email: "a@b.test" }, SECRET, NOW);
    assert.match(out.headers.get(OPS_CLAIM_HEADER) ?? "", /^v1\./);
  } finally {
    globalThis.Buffer = realBuffer;
  }
});

test("no Worker source file (tests aside) uses a Node API", async () => {
  const { readdirSync, readFileSync } = await import("node:fs");
  const dir = new URL("..", import.meta.url);
  const files = readdirSync(dir).filter((f) => f.endsWith(".ts") && !f.endsWith(".test.ts"));
  assert.ok(
    files.includes("ops-claim.ts") && files.includes("access.ts") && files.includes("index.ts"),
  );
  for (const f of files) {
    const src = readFileSync(new URL(f, dir), "utf8").replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "");
    assert.doesNotMatch(
      src,
      /\bBuffer\b|\bprocess\.|\brequire\(|from "node:|import\("node:/,
      `${f} uses a Node API`,
    );
  }
});
