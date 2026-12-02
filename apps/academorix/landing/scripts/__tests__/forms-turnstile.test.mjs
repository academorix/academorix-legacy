/**
 * ACA-2952 wave 2: Cloudflare Turnstile on the contact form (src/functions/forms/turnstile.function.ts, wired in
 * lib/forms/handler.ts). The brief's four cases through the real handler: enforced + no token
 * refused; not enforced unchanged; a bad token refused; Cloudflare unreachable when enforced
 * refused. Plus: the site key is handed out only while the check is on and both keys are set, the
 * reserved "unset" reads as missing, the other forms are never asked, and the token never reaches
 * the form's schema. Runs with no ResendApiKey and a stubbed `fetch`: nothing reaches the network.
 * Run: `pnpm --filter @academorix/web test`.
 */
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { afterEach, beforeEach, describe, it } from "node:test";

import "../../../../../packages/academorix/cli/src/core/scripts/structure/ts-resolve.script.mjs";

// As in forms-reference.test.mjs: Next's `after` by its file name, and no email package (JSX).
const NO_EMAIL =
  "data:text/javascript,export const renderEmail = () => { throw new Error('email rendered in a test') };";
registerHooks({
  resolve: (specifier, ctx, next) =>
    specifier === "@academorix/emails"
      ? { url: NO_EMAIL, shortCircuit: true }
      : next(specifier === "next/server" ? "next/server.js" : specifier, ctx),
});

const { formHandler } = await import("../../src/functions/forms/handler.function.ts");
const { resetRateLimit } = await import("../../src/functions/forms/rate-limit.function.ts");
const {
  checkFormTurnstile,
  CONTACT_TURNSTILE_ACTION,
  isLandingHost,
  presentKey,
  siteverifyBody,
  turnstileAsked,
  turnstileStatus,
  TURNSTILE_VERIFY_URL,
  withoutToken,
} = await import("../../src/functions/forms/turnstile.function.ts");
const { postForm } = await import("../../src/functions/forms/post.function.ts");

const SITE = "0x4AAAAAAAtestSiteKey00"; // shape only: not a real key
const SECRET = "test-secret-not-real";
const TOKEN = "XXXX.DUMMY.TOKEN.XXXX"; // shape only: not a real token

const saved = { ...process.env };
const realFetch = globalThis.fetch;
const realWarn = console.warn;
let siteverifyCalls = [];

/** Every fetch is refused, except siteverify when a test answers it. */
function network(siteverify) {
  siteverifyCalls = [];
  globalThis.fetch = async (url, init) => {
    if (String(url) === TURNSTILE_VERIFY_URL && siteverify) {
      siteverifyCalls.push(init.body);
      return siteverify(init.body);
    }
    throw new Error(`network used in a test: ${url}`);
  };
}

const verdict = (body, status = 200) => ({
  ok: status >= 200 && status < 300,
  status,
  json: async () => body,
});

beforeEach(() => {
  resetRateLimit();
  delete process.env.ResendApiKey;
  delete process.env.CONTACT_TURNSTILE;
  delete process.env.TurnstileSecretKey;
  delete process.env.TurnstileSiteKey;
  process.env.NODE_ENV = "development";
  network(null);
  console.warn = () => {};
});
afterEach(() => {
  process.env = { ...saved };
  globalThis.fetch = realFetch;
  console.warn = realWarn;
});

const contact = {
  name: "Sample Person",
  email: "sample@academy.example",
  topic: "sales",
  message: "A question about plans.",
  website: "",
};

let ipSeq = 0;
function post(kind, body) {
  ipSeq += 1;
  return formHandler(kind)(
    new Request(`https://academorix.test/api/forms/${kind}`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "cf-connecting-ip": `203.0.113.${ipSeq % 250}`,
      },
      body: JSON.stringify(body),
    }),
  );
}

function enforce() {
  process.env.CONTACT_TURNSTILE = "on";
  process.env.TurnstileSecretKey = SECRET;
  process.env.TurnstileSiteKey = SITE;
}

describe("the contact form, Turnstile not enforced (the default everywhere)", () => {
  it("is unchanged: accepted with no token, and Cloudflare is never asked", async () => {
    network(async () => verdict({ success: false }));
    const res = await post("contact", contact);
    const body = await res.json();
    assert.equal(res.status, 200, JSON.stringify(body));
    assert.equal(body.ok, true);
    assert.equal(siteverifyCalls.length, 0);
  });

  it("stays off for any switch value but exactly 'on'", () => {
    for (const v of [undefined, "", "off", "true", "1", "ON", "yes"])
      assert.equal(turnstileAsked("contact", { CONTACT_TURNSTILE: v }), false, String(v));
    assert.equal(turnstileAsked("contact", { CONTACT_TURNSTILE: " on " }), true);
  });

  it("hands out no site key", () => {
    assert.deepEqual(
      turnstileStatus("contact", { TurnstileSiteKey: SITE, TurnstileSecretKey: SECRET }),
      {},
    );
  });
});

describe("the contact form, Turnstile enforced", () => {
  beforeEach(enforce);

  it("refuses a submission with no token (400 turnstile_required), before validation", async () => {
    network(async () => verdict({ success: true }));
    for (const body of [
      contact,
      { ...contact, turnstileToken: "" },
      { ...contact, turnstileToken: 7 },
    ]) {
      const res = await post("contact", body);
      assert.equal(res.status, 400);
      assert.deepEqual(await res.json(), { ok: false, error: "turnstile_required" });
    }
    // Even an invalid message is refused for the check first: no field errors leak.
    const res = await post("contact", { website: "" });
    assert.deepEqual(await res.json(), { ok: false, error: "turnstile_required" });
    assert.equal(siteverifyCalls.length, 0);
  });

  it("refuses a bad token (403 turnstile_failed): Cloudflare says no, another form or host, too long", async () => {
    const cases = [
      async () => verdict({ success: false, "error-codes": ["invalid-input-response"] }),
      async () => verdict({ success: true, action: "public-help", hostname: "academorix.com" }),
      async () =>
        verdict({ success: true, action: CONTACT_TURNSTILE_ACTION, hostname: "evil.example" }),
      async () =>
        verdict({ success: "true", action: CONTACT_TURNSTILE_ACTION, hostname: "academorix.com" }),
    ];
    for (const answer of cases) {
      network(answer);
      const res = await post("contact", { ...contact, turnstileToken: TOKEN });
      assert.equal(res.status, 403);
      assert.deepEqual(await res.json(), { ok: false, error: "turnstile_failed" });
    }
    network(async () =>
      verdict({ success: true, action: CONTACT_TURNSTILE_ACTION, hostname: "academorix.com" }),
    );
    const long = await post("contact", { ...contact, turnstileToken: "x".repeat(2049) });
    assert.equal(long.status, 403);
    assert.equal(siteverifyCalls.length, 0, "a token that is too long is never sent to Cloudflare");
  });

  it("refuses when Cloudflare is unreachable or answers non-2xx (503 turnstile_unavailable)", async () => {
    for (const answer of [
      async () => {
        throw new TypeError("fetch failed");
      },
      async () => verdict({}, 502),
    ]) {
      network(answer);
      const res = await post("contact", { ...contact, turnstileToken: TOKEN });
      assert.equal(res.status, 503);
      assert.deepEqual(await res.json(), { ok: false, error: "turnstile_unavailable" });
    }
  });

  it("refuses while the secret is missing or the reserved 'unset' (503), before Cloudflare", async () => {
    for (const secret of [undefined, "", "unset"]) {
      if (secret === undefined) delete process.env.TurnstileSecretKey;
      else process.env.TurnstileSecretKey = secret;
      network(async () =>
        verdict({ success: true, action: CONTACT_TURNSTILE_ACTION, hostname: "academorix.com" }),
      );
      const res = await post("contact", { ...contact, turnstileToken: TOKEN });
      assert.equal(res.status, 503);
      assert.equal(siteverifyCalls.length, 0);
    }
  });

  it("accepts a good token: only the secret and the token go to Cloudflare; the schema never sees the token", async () => {
    network(async () =>
      verdict({ success: true, action: CONTACT_TURNSTILE_ACTION, hostname: "www.academorix.com" }),
    );
    const res = await post("contact", { ...contact, turnstileToken: TOKEN });
    const body = await res.json();
    assert.equal(res.status, 200, JSON.stringify(body));
    assert.equal(body.ok, true);
    assert.equal(siteverifyCalls.length, 1);
    const sent = siteverifyCalls[0];
    assert.equal(sent.get("secret"), SECRET);
    assert.equal(sent.get("response"), TOKEN);
    assert.deepEqual([...sent.keys()].sort(), ["response", "secret"]);
    assert.equal(sent.has("remoteip"), false);
    assert.deepEqual(withoutToken({ a: 1, turnstileToken: TOKEN }), { a: 1 });
    assert.equal(withoutToken(null), null);
  });

  it("hands out the site key only with both keys set and the key in Cloudflare's shape", () => {
    assert.deepEqual(turnstileStatus("contact", process.env), { turnstileSiteKey: SITE });
    assert.deepEqual(
      turnstileStatus("contact", { ...process.env, TurnstileSecretKey: "unset" }),
      {},
    );
    assert.deepEqual(turnstileStatus("contact", { ...process.env, TurnstileSiteKey: "unset" }), {});
    assert.deepEqual(
      turnstileStatus("contact", { ...process.env, TurnstileSiteKey: "<script>" }),
      {},
    );
    assert.deepEqual(turnstileStatus("newsletter", process.env), {});
  });

  it("never asks the other landing forms", async () => {
    for (const kind of ["demo", "dpa", "beta", "enterprise", "newsletter", "oversight"]) {
      assert.equal(turnstileAsked(kind, process.env), false);
      assert.equal(await checkFormTurnstile({ kind, token: undefined, env: process.env }), null);
    }
  });
});

describe("no client address to siteverify (ACA-2981)", () => {
  const IP = "198.51.100.23";
  const CLIENT_FIELDS = [
    "remoteip",
    "remoteIp",
    "remote_ip",
    "ip",
    "x-forwarded-for",
    "cf-connecting-ip",
    "x-real-ip",
    "user-agent",
  ];
  function noClientFields(body) {
    assert.deepEqual([...body.keys()].sort(), ["response", "secret"]);
    for (const f of CLIENT_FIELDS) assert.equal(body.has(f), false, f);
    assert.equal(body.toString().includes(IP), false);
  }

  it("the body is the secret and the token only", () => {
    noClientFields(siteverifyBody({ secret: SECRET, token: TOKEN }));
    // An address handed in anyway is not copied.
    noClientFields(siteverifyBody({ secret: SECRET, token: TOKEN, remoteIp: IP, ip: IP }));
  });

  it("the contact form sends none, whatever address headers the request carries, on pass, refusal and Cloudflare down", async () => {
    enforce();
    const answers = [
      async () =>
        verdict({ success: true, action: CONTACT_TURNSTILE_ACTION, hostname: "academorix.com" }),
      async () => verdict({ success: false, "error-codes": ["invalid-input-response"] }),
      async () => verdict({}, 503),
      async () => {
        throw new Error("unreachable");
      },
    ];
    const bodies = [];
    for (const answer of answers) {
      network(answer);
      await formHandler("contact")(
        new Request("https://academorix.test/api/forms/contact", {
          method: "POST",
          headers: {
            "content-type": "application/json",
            "cf-connecting-ip": IP,
            "x-forwarded-for": `${IP}, 10.0.0.1`,
            "x-real-ip": IP,
            "true-client-ip": IP,
          },
          body: JSON.stringify({ ...contact, turnstileToken: TOKEN, remoteip: IP }),
        }),
      );
      bodies.push(...siteverifyCalls);
    }
    assert.equal(bodies.length, answers.length);
    for (const body of bodies) noClientFields(body);
  });

  it("the check takes no address: one handed in is ignored", async () => {
    enforce();
    network(async () =>
      verdict({ success: true, action: CONTACT_TURNSTILE_ACTION, hostname: "academorix.com" }),
    );
    assert.equal(
      await checkFormTurnstile({ kind: "contact", token: TOKEN, remoteIp: IP, env: process.env }),
      null,
    );
    assert.equal(siteverifyCalls.length, 1);
    noClientFields(siteverifyCalls[0]);
  });
});

describe("the pure rules", () => {
  it("reads 'unset' and empty as missing", () => {
    assert.equal(presentKey("unset"), undefined);
    assert.equal(presentKey(""), undefined);
    assert.equal(presentKey(undefined), undefined);
    assert.equal(presentKey("x"), "x");
  });

  it("knows the landing's hosts; localhost only on a local run", () => {
    for (const h of [
      "academorix.com",
      "WWW.academorix.com",
      "staging.academorix.com",
      "academorix.online",
    ])
      assert.equal(isLandingHost(h), true, h);
    for (const h of ["help.academorix.com", "console.academorix.com", "evil.example", "", null, 4])
      assert.equal(isLandingHost(h), false, String(h));
    assert.equal(isLandingHost("localhost"), false);
    assert.equal(isLandingHost("localhost", true), true);
  });
});

describe("the form's reading of a refusal (lib/forms/post.ts)", () => {
  function answer(status, body) {
    globalThis.fetch = async () => ({
      ok: status >= 200 && status < 300,
      status,
      headers: { get: () => null },
      json: async () => body,
    });
  }
  beforeEach(() => {
    globalThis.window = { location: { pathname: "/en/contact" } };
  });
  afterEach(() => {
    delete globalThis.window;
  });

  it("a refused or missing check is 'try again', Cloudflare down is 'unavailable', never 'invalid'", async () => {
    answer(400, { ok: false, error: "turnstile_required" });
    assert.deepEqual(await postForm("/api/forms/contact", {}), {
      kind: "failed",
      failure: "deliveryFailed",
    });
    answer(403, { ok: false, error: "turnstile_failed" });
    assert.deepEqual(await postForm("/api/forms/contact", {}), {
      kind: "failed",
      failure: "deliveryFailed",
    });
    answer(503, { ok: false, error: "turnstile_unavailable" });
    assert.deepEqual(await postForm("/api/forms/contact", {}), {
      kind: "failed",
      failure: "unavailable",
    });
  });
});
