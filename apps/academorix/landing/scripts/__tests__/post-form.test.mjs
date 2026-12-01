/**
 * HIGH RISK (forms that send personal data): the one `postForm` (src/functions/forms/post.function.ts) and the thin
 * adapters over it (`submitForm`, `submitDemo`, `submitApplication`, `submitLeadForm`) must send
 * the same REQUEST and give the same RESULT as the functions they replaced.
 *
 * The oracles below are those functions copied from the tree before the switch (types removed,
 * nothing else changed): `ORACLE.formStates` was `kit/form-states.tsx:postForm`, `ORACLE.form` was
 * `src/functions/forms/submit.function.ts:submitForm`, `ORACLE.demo` was `demo/submit.ts:submitDemo`, `ORACLE.apply` was
 * `founding/submit.ts:submitApplication`, `ORACLE.inline` was the `post` function inside
 * `orgs/contact-form.tsx` (`/api/forms/enterprise`) and `oversight/briefing-form.tsx`
 * (`/api/forms/oversight`), which differed by the URL only. Every block runs oracle and new code
 * against the same stubbed `fetch` that records each call, for every answer row below, and asserts
 * equal recorded calls (URL, method, header names in order and values, raw body string, every other
 * option) and equal results (including a rejection). Each submit makes exactly one `fetch` call.
 * Run: `pnpm --filter @academorix/landing test`.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";

import "../../../../../packages/academorix/cli/src/core/scripts/structure/ts-resolve.script.mjs";

const { PAGE_LOCALE_HEADER } = await import("../../src/functions/forms/acknowledge.function.ts");
const { localeOfPath } = await import("../../src/functions/i18n/locale.function.ts");

/* ------------------------------------------------------------------ oracles (the old code) */

// kit/form-states.tsx:postForm
const FS_FAILURES = {
  unavailable: "unavailable",
  delivery_failed: "deliveryFailed",
};
const FS_DEFAULT_WAIT = 60;
async function oracleFormStates(url, values) {
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        [PAGE_LOCALE_HEADER]: localeOfPath(window.location.pathname),
      },
      body: JSON.stringify(values),
    });
    const body = await res.json().catch(() => ({}));
    if (res.ok && body.ok) {
      if (body.already === true) return { kind: "already" };
      return { kind: "sent", reference: body.reference };
    }
    if (res.status === 429 || body.error === "rate_limited") {
      const wait = Number(res.headers.get("Retry-After"));
      return { kind: "limit", retryAfter: wait > 0 ? Math.ceil(wait) : FS_DEFAULT_WAIT };
    }
    if (body.errors && Object.keys(body.errors).length)
      return { kind: "invalid", errors: body.errors };
    const failure =
      FS_FAILURES[body.error ?? ""] ??
      (res.status === 404 || res.status === 503
        ? "unavailable"
        : res.status >= 500
          ? "deliveryFailed"
          : "invalid");
    return { kind: "failed", failure };
  } catch {
    return {
      kind: "failed",
      failure:
        typeof navigator !== "undefined" && navigator.onLine === false
          ? "offline"
          : "deliveryFailed",
    };
  }
}

// src/functions/forms/submit.function.ts:submitForm
const SF_FAILURES = {
  rate_limited: "rateLimited",
  unavailable: "unavailable",
  delivery_failed: "deliveryFailed",
};
async function oracleSubmitForm(kind, values) {
  try {
    const res = await fetch(`/api/forms/${kind}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        // The page's language, for the visitor's acknowledgement email (NL2).
        [PAGE_LOCALE_HEADER]: localeOfPath(window.location.pathname),
      },
      body: JSON.stringify(values),
    });
    const body = await res.json().catch(() => ({}));
    if (res.ok && body.ok) return { ok: true };
    return { ok: false, errors: body.errors, failure: SF_FAILURES[body.error ?? ""] ?? "invalid" };
  } catch {
    return { ok: false, failure: "offline" };
  }
}

// demo/submit.ts:submitDemo
const DEMO_FAILURES = {
  rate_limited: "wait",
  unavailable: "mail",
  delivery_failed: "retry",
};
const REFERENCE = /^[0-9a-f]{8}$/i;
async function oracleSubmitDemo(values) {
  let res;
  try {
    res = await fetch("/api/forms/demo", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        // The page's language, for the visitor's acknowledgement email (NL2).
        [PAGE_LOCALE_HEADER]: localeOfPath(window.location.pathname),
      },
      body: JSON.stringify(values),
    });
  } catch {
    return { ok: false, failure: navigator.onLine === false ? "offline" : "retry" };
  }
  const body = await res.json().catch(() => ({}));
  if (res.ok && body.ok) {
    const ref = typeof body.ref === "string" && REFERENCE.test(body.ref) ? body.ref : undefined;
    return { ok: true, reference: ref };
  }
  // A refused request (400, 413, 415) goes back to the fields; a server fault may be tried again.
  const failure = DEMO_FAILURES[body.error ?? ""] ?? (res.status >= 500 ? "retry" : "invalid");
  const after = Number(res.headers.get("Retry-After"));
  return {
    ok: false,
    failure,
    errors: body.errors,
    retryAfter: Number.isFinite(after) && after > 0 ? after : undefined,
  };
}

// founding/submit.ts:submitApplication
const APPLY_FAILURES = {
  rate_limited: "rateLimited",
  unavailable: "unavailable",
  delivery_failed: "deliveryFailed",
};
async function oracleSubmitApplication(values) {
  let res;
  try {
    res = await fetch("/api/forms/demo", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        // The page's language, for the visitor's acknowledgement email (NL2).
        [PAGE_LOCALE_HEADER]: localeOfPath(window.location.pathname),
      },
      body: JSON.stringify(values),
    });
  } catch {
    return { ok: false, failure: navigator.onLine === false ? "offline" : "deliveryFailed" };
  }
  const body = await res.json().catch(() => ({}));
  if (res.ok && body.ok) {
    const ref = typeof body.ref === "string" && REFERENCE.test(body.ref) ? body.ref : undefined;
    return { ok: true, reference: ref };
  }
  // A refused request (400, 413, 415) goes back to the fields; a server fault may be tried again.
  const failure =
    APPLY_FAILURES[body.error ?? ""] ?? (res.status >= 500 ? "deliveryFailed" : "invalid");
  return { ok: false, failure, errors: body.errors };
}

// orgs/contact-form.tsx and oversight/briefing-form.tsx: the inline `post` (the two were the same
// text but for the URL: /api/forms/enterprise and /api/forms/oversight)
const INLINE_FAILURES = {
  rate_limited: "rateLimited",
  unavailable: "unavailable",
  delivery_failed: "deliveryFailed",
};
async function oracleInlinePost(url, values) {
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        [PAGE_LOCALE_HEADER]: localeOfPath(window.location.pathname),
      },
      body: JSON.stringify(values),
    });
    const body = await res.json().catch(() => ({}));
    if (res.ok && body.ok) return { ok: true };
    const failure =
      INLINE_FAILURES[body.error ?? ""] ??
      (res.status === 404 || res.status >= 500 ? "unavailable" : "invalid");
    return { ok: false, errors: body.errors, failure };
  } catch {
    return { ok: false, failure: "offline" };
  }
}

/* ------------------------------------------------------------------ the answer rows */

const json = (o) => JSON.stringify(o);
/** Every answer a form endpoint can give, or a client can meet. `net` is a failed request. */
const ROWS = [
  { row: "200 ok", status: 200, text: json({ ok: true }) },
  { row: "200 ok with already", status: 200, text: json({ ok: true, already: true }) },
  { row: "200 ok with already false", status: 200, text: json({ ok: true, already: false }) },
  { row: "200 ok with ref", status: 200, text: json({ ok: true, ref: "a1b2c3d4" }) },
  { row: "200 ok with ref upper case", status: 200, text: json({ ok: true, ref: "A1B2C3D4" }) },
  { row: "200 ok with ref too long", status: 200, text: json({ ok: true, ref: "a1b2c3d4e" }) },
  { row: "200 ok with ref not a string", status: 200, text: json({ ok: true, ref: 12345678 }) },
  { row: "200 ok with reference", status: 200, text: json({ ok: true, reference: "AC-1042" }) },
  {
    row: "200 ok with ref and reference",
    status: 200,
    text: json({ ok: true, ref: "a1b2c3d4", reference: "AC-1042" }),
  },
  { row: "200 ok with delivered", status: 200, text: json({ ok: true, delivered: false }) },
  { row: "200 ok false", status: 200, text: json({ ok: false }) },
  { row: "200 ok false with error", status: 200, text: json({ ok: false, error: "unavailable" }) },
  { row: "200 empty object", status: 200, text: "{}" },
  { row: "200 invalid JSON", status: 200, text: "{ok: tru" },
  { row: "200 empty body", status: 200, text: "" },
  { row: "200 non-JSON html", status: 200, text: "<html>ok</html>" },
  { row: "200 JSON null", status: 200, text: "null" },
  { row: "200 JSON array", status: 200, text: "[]" },
  {
    row: "400 field errors",
    status: 400,
    text: json({ errors: { email: "Enter a valid email", name: "Required" } }),
  },
  { row: "400 empty errors", status: 400, text: json({ errors: {} }) },
  { row: "400 no body keys", status: 400, text: "{}" },
  { row: "400 error code only", status: 400, text: json({ error: "invalid" }) },
  { row: "400 rate_limited code", status: 400, text: json({ error: "rate_limited" }) },
  { row: "400 unavailable code", status: 400, text: json({ error: "unavailable" }) },
  { row: "400 delivery_failed code", status: 400, text: json({ error: "delivery_failed" }) },
  { row: "400 unknown code", status: 400, text: json({ error: "teapot" }) },
  { row: "400 inherited key as code", status: 400, text: json({ error: "toString" }) },
  {
    row: "429 with Retry-After seconds",
    status: 429,
    text: json({ error: "rate_limited" }),
    headers: { "Retry-After": "30" },
  },
  {
    row: "429 with Retry-After fraction",
    status: 429,
    text: json({ error: "rate_limited" }),
    headers: { "Retry-After": "12.4" },
  },
  {
    row: "429 with Retry-After HTTP date",
    status: 429,
    text: json({ error: "rate_limited" }),
    headers: { "Retry-After": "Wed, 21 Oct 2099 07:28:00 GMT" },
  },
  {
    row: "429 with Retry-After zero",
    status: 429,
    text: json({ error: "rate_limited" }),
    headers: { "Retry-After": "0" },
  },
  {
    row: "429 with Retry-After negative",
    status: 429,
    text: json({ error: "rate_limited" }),
    headers: { "Retry-After": "-5" },
  },
  {
    row: "429 with Retry-After empty",
    status: 429,
    text: json({ error: "rate_limited" }),
    headers: { "Retry-After": "" },
  },
  { row: "429 without Retry-After", status: 429, text: json({ error: "rate_limited" }) },
  { row: "429 without a body", status: 429, text: "" },
  {
    row: "429 non-JSON with Retry-After",
    status: 429,
    text: "slow down",
    headers: { "Retry-After": "7" },
  },
  {
    row: "400 rate_limited code with Retry-After",
    status: 400,
    text: json({ error: "rate_limited" }),
    headers: { "Retry-After": "9" },
  },
  {
    row: "500 delivery_failed with Retry-After",
    status: 500,
    text: json({ error: "delivery_failed" }),
    headers: { "Retry-After": "11" },
  },
  { row: "404", status: 404, text: json({ error: "not_found" }) },
  { row: "404 no body", status: 404, text: "" },
  { row: "413", status: 413, text: json({ error: "too_large" }) },
  { row: "413 no body", status: 413, text: "" },
  { row: "415", status: 415, text: json({ error: "unsupported" }) },
  { row: "415 no body", status: 415, text: "" },
  { row: "500", status: 500, text: json({ error: "internal" }) },
  { row: "500 delivery_failed", status: 500, text: json({ error: "delivery_failed" }) },
  { row: "500 unavailable", status: 500, text: json({ error: "unavailable" }) },
  { row: "500 JSON null", status: 500, text: "null" },
  { row: "500 non-JSON html", status: 500, text: "<h1>oops</h1>" },
  { row: "502", status: 502, text: "" },
  { row: "502 delivery_failed", status: 502, text: json({ error: "delivery_failed" }) },
  { row: "503", status: 503, text: json({ error: "unavailable" }) },
  { row: "503 no body", status: 503, text: "" },
  { row: "503 with errors", status: 503, text: json({ errors: { email: "x" } }) },
  { row: "network failure online", net: true, online: true },
  { row: "network failure offline", net: true, online: false },
];

const LOCALES = [
  ["en", "/"],
  ["en", "/demo"],
  ["ar", "/ar/demo"],
  ["ru", "/ru/safety"],
  ["hi", "/hi/contact"],
  ["zh-hans", "/zh-hans/pricing"],
];

const VALUES = {
  name: "Huda Saleh",
  email: "huda@example.com",
  consent: true,
  sports: ["football", "swimming"],
  website: "",
};
const FILLED = { ...VALUES, website: "https://bot.example" };

/* ------------------------------------------------------------------ recording stub */

function setGlobal(key, value) {
  const had = Object.getOwnPropertyDescriptor(globalThis, key);
  Object.defineProperty(globalThis, key, { value, configurable: true, writable: true });
  return () => {
    if (had) Object.defineProperty(globalThis, key, had);
    else delete globalThis[key];
  };
}

const sortedObject = (o) =>
  Object.fromEntries(Object.entries(o).sort(([a], [b]) => (a < b ? -1 : 1)));

/** Run `fn(...args)` against one answer row; return what it sent and what it gave back. */
async function run(fn, args, row, pathname, offline) {
  const calls = [];
  const restore = [
    setGlobal("window", { location: { pathname } }),
    setGlobal("navigator", { onLine: row.online ?? !offline }),
    setGlobal("fetch", async (...fetchArgs) => {
      const [url, init] = fetchArgs;
      calls.push({
        url,
        argCount: fetchArgs.length,
        keys: Object.keys(init ?? {}),
        method: init?.method,
        headerNames: Object.keys(init?.headers ?? {}),
        headers: sortedObject(init?.headers ?? {}),
        body: init?.body,
        parsedBody: typeof init?.body === "string" ? JSON.parse(init.body) : init?.body,
        credentials: init?.credentials,
        cache: init?.cache,
        keepalive: init?.keepalive,
        signal: init?.signal !== undefined,
      });
      if (row.net) throw new TypeError("Failed to fetch");
      return new Response(row.text, { status: row.status, headers: row.headers });
    }),
  ];
  let outcome;
  try {
    outcome = { result: await fn(...args) };
  } catch (e) {
    outcome = { threw: `${e?.name}: ${e?.message}` };
  } finally {
    for (const r of restore.reverse()) r();
  }
  return { calls, ...outcome };
}

/** One block per old function: oracle against the new code, for every row and every locale. */
function block(name, { oracle, adapter, args, url }) {
  describe(name, () => {
    for (const r of ROWS) {
      it(`${r.row}: same request, same result`, async () => {
        const before = await run(oracle, args(VALUES), r, "/ar/demo", false);
        const after = await run(await adapter(), args(VALUES), r, "/ar/demo", false);
        assert.equal(before.calls.length, 1, "the oracle makes one fetch call");
        assert.equal(after.calls.length, 1, "one fetch call per submit");
        assert.deepStrictEqual(after, before);
        assert.equal(after.calls[0].url, url(VALUES));
      });
    }
    for (const [locale, path] of LOCALES) {
      it(`page language ${locale} (${path}): same request`, async () => {
        const r = ROWS[0];
        const before = await run(oracle, args(VALUES), r, path, false);
        const after = await run(await adapter(), args(VALUES), r, path, false);
        assert.deepStrictEqual(after, before);
        assert.equal(after.calls[0].headers[PAGE_LOCALE_HEADER], locale);
        assert.deepEqual(after.calls[0].headerNames, ["Content-Type", "x-page-locale"]);
      });
    }
    it("honeypot filled: the same body, the trap field kept where the caller put it", async () => {
      for (const r of [ROWS[0], ROWS.find((x) => x.row === "400 field errors")]) {
        const before = await run(oracle, args(FILLED), r, "/ar/demo", false);
        const after = await run(await adapter(), args(FILLED), r, "/ar/demo", false);
        assert.deepStrictEqual(after, before);
        assert.equal(after.calls[0].body, JSON.stringify(FILLED));
        assert.equal(after.calls[0].parsedBody.website, "https://bot.example");
      }
    });
    it("the request, spelled out: URL, POST, two headers, the body string, no other option", async () => {
      const after = await run(await adapter(), args(FILLED), ROWS[0], "/ar/demo", false);
      assert.deepStrictEqual(after.calls[0], {
        url: url(FILLED),
        argCount: 2,
        keys: ["method", "headers", "body"],
        method: "POST",
        headerNames: ["Content-Type", "x-page-locale"],
        headers: { "Content-Type": "application/json", "x-page-locale": "ar" },
        body: '{"name":"Huda Saleh","email":"huda@example.com","consent":true,"sports":["football","swimming"],"website":"https://bot.example"}',
        parsedBody: FILLED,
        credentials: undefined,
        cache: undefined,
        keepalive: undefined,
        signal: false,
      });
    });
  });
}

/* ------------------------------------------------------------------ blocks */

block("kit/form-states postForm (the old oracle) against lib/forms/post postForm", {
  oracle: (url, values) => oracleFormStates(url, values),
  adapter: async () => (await import("../../src/functions/forms/post.function.ts")).postForm,
  args: (values) => ["/api/forms/contact", values],
  url: () => "/api/forms/contact",
});

block("lib/forms/submit submitForm (dpa, beta) against the old submitForm", {
  oracle: (kind, values) => oracleSubmitForm(kind, values),
  adapter: async () => (await import("../../src/functions/forms/submit.function.ts")).submitForm,
  args: (values) => ["dpa", values],
  url: () => "/api/forms/dpa",
});
block("lib/forms/submit submitForm for the beta endpoint", {
  oracle: (kind, values) => oracleSubmitForm(kind, values),
  adapter: async () => (await import("../../src/functions/forms/submit.function.ts")).submitForm,
  args: (values) => ["beta", values],
  url: () => "/api/forms/beta",
});

block("demo/submit submitDemo against the old submitDemo", {
  oracle: (values) => oracleSubmitDemo(values),
  adapter: async () =>
    (await import("../../src/components/land/sections/demo/submit.ts")).submitDemo,
  args: (values) => [values],
  url: () => "/api/forms/demo",
});

block("founding/submit submitApplication against the old submitApplication", {
  oracle: (values) => oracleSubmitApplication(values),
  adapter: async () =>
    (await import("../../src/components/land/sections/founding/submit.ts")).submitApplication,
  args: (values) => [values],
  url: () => "/api/forms/demo",
});

block("inline post of the enterprise form against submitLeadForm", {
  oracle: (url, values) => oracleInlinePost(url, values),
  adapter: async () =>
    (await import("../../src/functions/forms/submit.function.ts")).submitLeadForm,
  args: (values) => ["/api/forms/enterprise", values],
  url: () => "/api/forms/enterprise",
});
block("inline post of the Oversight briefing form against submitLeadForm", {
  oracle: (url, values) => oracleInlinePost(url, values),
  adapter: async () =>
    (await import("../../src/functions/forms/submit.function.ts")).submitLeadForm,
  args: (values) => ["/api/forms/oversight", values],
  url: () => "/api/forms/oversight",
});

describe("postForm, the table of answers", () => {
  it("reads each answer into one kind", async () => {
    const { postForm } = await import("../../src/functions/forms/post.function.ts");
    const kinds = {};
    for (const r of ROWS) {
      const out = await run(postForm, ["/api/forms/newsletter", VALUES], r, "/", false);
      kinds[r.row] = out.result ?? out.threw;
    }
    assert.deepEqual(kinds["200 ok"], { kind: "sent", reference: undefined });
    assert.deepEqual(kinds["200 ok with already"], { kind: "already" });
    assert.deepEqual(kinds["200 ok with reference"], { kind: "sent", reference: "AC-1042" });
    assert.deepEqual(kinds["429 with Retry-After seconds"], { kind: "limit", retryAfter: 30 });
    assert.deepEqual(kinds["429 without Retry-After"], { kind: "limit", retryAfter: 60 });
    assert.deepEqual(kinds["400 field errors"], {
      kind: "invalid",
      errors: { email: "Enter a valid email", name: "Required" },
    });
    assert.deepEqual(kinds["404"], { kind: "failed", failure: "unavailable" });
    assert.deepEqual(kinds["500"], { kind: "failed", failure: "deliveryFailed" });
    assert.deepEqual(kinds["network failure offline"], { kind: "failed", failure: "offline" });
  });
});
