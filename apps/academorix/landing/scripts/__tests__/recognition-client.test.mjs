/**
 * The public certificate check's client (`src/functions/recognition/client.function.ts`): URL building, normalisation,
 * status mapping, the 429 countdown, malformed input, 5xx, never throwing, never logging the number
 * or the token, and the masking of both in addresses (`src/functions/recognition/private-path.function.ts`).
 * The contract is `.claude/worktrees/PUBLIC-CERTIFICATE-CHECK-CONTRACT.md`.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import "../../../../../packages/academorix/cli/src/core/scripts/structure/ts-resolve.script.mjs";

const WEB = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const C = await import("../../src/functions/recognition/client.function.ts");
const P = await import("../../src/functions/recognition/private-path.function.ts");
const F = await import("../../src/functions/recognition/format.function.ts");

const ORIGIN = "https://api.example.test";
const TOKEN = "7Gk2Qx9fT4mWz8LbQ1xZ3a";

/** A fetch that records its calls and answers once. */
function stub(answer) {
  const calls = [];
  const fetch = async (url, init) => {
    calls.push({ url: String(url), init });
    if (answer instanceof Error) throw answer;
    return answer;
  };
  return { calls, deps: { origin: ORIGIN, fetch } };
}
const json = (body, init = {}) =>
  new Response(JSON.stringify(body), {
    status: 200,
    headers: { "content-type": "application/json" },
    ...init,
  });

const VALID = {
  status: "valid",
  award: { kind: "player_of_the_month", title: "Player of the Month, October 2026" },
  academy: { name: "Elite Sports Academy" },
  issuedOn: "2026-11-02",
};

test("normaliseNumber: trims, upper-cases, and refuses anything that cannot be a number", () => {
  assert.equal(C.normaliseNumber("  elt-2026-0481 "), "ELT-2026-0481");
  for (const bad of [
    "",
    "   ",
    "A",
    "ELT 2026 0481",
    "ELT/2026",
    "<script>",
    "-ELT-1",
    "É-1234",
    42,
    null,
    undefined,
  ])
    assert.equal(C.normaliseNumber(bad), null, String(bad));
  assert.equal(C.normaliseNumber("A".repeat(32)), "A".repeat(32));
  assert.equal(C.normaliseNumber("A".repeat(33)), null);
});

test("normaliseToken: base64url of 22 characters or more", () => {
  assert.equal(C.normaliseToken(TOKEN), TOKEN);
  assert.equal(C.normaliseToken("short"), null);
  assert.equal(C.normaliseToken(`${TOKEN}/..`), null);
  assert.equal(C.normaliseToken(`${TOKEN} `), TOKEN);
});

test("checkCertificate: builds the contract URL, no credentials, never cached", async () => {
  const { calls, deps } = stub(json(VALID));
  const out = await C.checkCertificate(deps, " elt-2026-0481 ");
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, `${ORIGIN}/recognition/public/check?number=ELT-2026-0481`);
  assert.equal(calls[0].init.cache, "no-store");
  assert.equal(calls[0].init.redirect, "manual");
  assert.equal(calls[0].init.credentials, undefined);
  assert.equal(out.kind, "answer");
  assert.equal(out.answer.status, "valid");
  assert.equal(out.answer.award.title, "Player of the Month, October 2026");
  assert.equal(out.answer.academy.name, "Elite Sports Academy");
  assert.equal(out.answer.issuedOn, "2026-11-02");
});

test("a typed number never shows a name, even if the service sends one", async () => {
  const { deps } = stub(json({ ...VALID, holder: { name: "Zayd Example" }, group: "U10 Boys" }));
  const out = await C.checkCertificate(deps, "ELT-2026-0481");
  assert.equal(out.answer.holder, undefined);
  assert.equal(JSON.stringify(out).includes("Zayd"), false);
  assert.equal(JSON.stringify(out).includes("U10"), false);
});

test("getCertificateByToken: the QR token may carry the name as printed, nothing else personal", async () => {
  const { calls, deps } = stub(
    json({ ...VALID, holder: { name: "Zayd", dob: "2016-01-01" }, group: "U10 Boys" }),
  );
  const out = await C.getCertificateByToken(deps, TOKEN);
  assert.equal(calls[0].url, `${ORIGIN}/recognition/public/certificate/${TOKEN}`);
  assert.deepEqual(out.answer.holder, { name: "Zayd" });
  const text = JSON.stringify(out);
  assert.equal(text.includes("2016"), false);
  assert.equal(text.includes("U10"), false);
});

test("status mapping: valid, revoked with its date, not_found with nothing else", async () => {
  const revoked = await C.checkCertificate(
    stub(json({ ...VALID, status: "revoked", revokedOn: "2026-10-10" })).deps,
    "ELT-2026-0440",
  );
  assert.equal(revoked.answer.status, "revoked");
  assert.equal(revoked.answer.revokedOn, "2026-10-10");
  // a valid certificate has no revocation date, whatever is sent
  const valid = await C.checkCertificate(
    stub(json({ ...VALID, revokedOn: "2026-10-10" })).deps,
    "ELT-2026-0481",
  );
  assert.equal(valid.answer.revokedOn, undefined);
  const none = await C.checkCertificate(
    stub(json({ status: "not_found", award: VALID.award, academy: VALID.academy })).deps,
    "ELT-2026-9999",
  );
  assert.deepEqual(none, { kind: "answer", answer: { status: "not_found" } });
});

test("a found certificate without an award or an academy is not the contract: unavailable", async () => {
  for (const body of [
    { status: "valid" },
    { status: "valid", award: { kind: "x", title: "T" } },
    { status: "weird" },
    [],
    "ok",
    null,
  ])
    assert.deepEqual(await C.checkCertificate(stub(json(body)).deps, "ELT-2026-0481"), {
      kind: "unavailable",
    });
});

test("service text is kept as text and bounded; bad days are dropped", async () => {
  const out = await C.checkCertificate(
    stub(
      json({
        ...VALID,
        award: { kind: "k", title: `<img src=x onerror=alert(1)>${"x".repeat(500)}` },
        issuedOn: "2026-13-45",
      }),
    ).deps,
    "ELT-2026-0481",
  );
  assert.ok(out.answer.award.title.startsWith("<img"), "kept as text: React escapes it");
  assert.ok(out.answer.award.title.length <= 160);
  assert.equal(out.answer.issuedOn, undefined);
});

test("malformed number or token is not_found and never reaches the service", async () => {
  const { calls, deps } = stub(json(VALID));
  assert.deepEqual(await C.checkCertificate(deps, "../etc/passwd"), {
    kind: "answer",
    answer: { status: "not_found" },
  });
  assert.deepEqual(await C.checkCertificate(deps, ""), {
    kind: "answer",
    answer: { status: "not_found" },
  });
  assert.deepEqual(await C.getCertificateByToken(deps, "nope"), {
    kind: "answer",
    answer: { status: "not_found" },
  });
  assert.equal(calls.length, 0);
});

test("429 is limited, with the seconds from Retry-After", async () => {
  const limited = (retry) =>
    stub(new Response("{}", { status: 429, headers: retry ? { "retry-after": retry } : {} })).deps;
  assert.deepEqual(await C.checkCertificate(limited("272"), "ELT-2026-0429"), {
    kind: "limited",
    retryAfterSeconds: 272,
  });
  assert.equal(
    (await C.checkCertificate(limited(), "ELT-2026-0429")).retryAfterSeconds,
    C.DEFAULT_RETRY_SECONDS,
  );
  assert.equal((await C.getCertificateByToken(limited("90"), TOKEN)).retryAfterSeconds, 90);
});

test("retryAfterSeconds: seconds, an HTTP date, clamped, defaulted", () => {
  const now = Date.parse("2026-11-16T10:00:00Z");
  assert.equal(C.retryAfterSeconds("0", now), 1);
  assert.equal(C.retryAfterSeconds("999999", now), 3600);
  assert.equal(C.retryAfterSeconds("Mon, 16 Nov 2026 10:04:32 GMT", now), 272);
  assert.equal(C.retryAfterSeconds("Mon, 16 Nov 2026 09:00:00 GMT", now), 1);
  for (const junk of ["soon", "-5", "1.5", "", "  ", null, undefined])
    assert.equal(C.retryAfterSeconds(junk, now), C.DEFAULT_RETRY_SECONDS, String(junk));
});

test("5xx, 404 for the route, other errors, redirects, bad JSON, a dead service: unavailable", async () => {
  for (const res of [
    new Response("{}", { status: 500 }),
    new Response("{}", { status: 503 }),
    new Response("{}", { status: 404 }),
    new Response("{}", { status: 401 }),
    new Response("{}", { status: 302, headers: { location: "https://elsewhere.test" } }),
    new Response("not json", { status: 200 }),
    new Error("connect ECONNREFUSED"),
    new DOMException("timed out", "TimeoutError"),
  ])
    assert.deepEqual(await C.checkCertificate(stub(res).deps, "ELT-2026-0481"), {
      kind: "unavailable",
    });
  // no API in this environment
  assert.deepEqual(await C.checkCertificate({ origin: null }, "ELT-2026-0481"), {
    kind: "unavailable",
  });
});

test("the forwarded address headers are passed along; a failing forwarder does not stop the check", async () => {
  const { calls, deps } = stub(json(VALID));
  await C.checkCertificate(
    { ...deps, forward: async () => ({ "X-Forwarded-For": "203.0.113.9" }) },
    "ELT-2026-0481",
  );
  assert.equal(calls[0].init.headers["X-Forwarded-For"], "203.0.113.9");
  const failing = stub(json(VALID));
  const out = await C.checkCertificate(
    { ...failing.deps, forward: async () => Promise.reject(new Error("no request")) },
    "ELT-2026-0481",
  );
  assert.equal(out.kind, "answer");
});

test("never logs the number or the token, not even when the call fails", async () => {
  const seen = [];
  const original = {};
  for (const m of ["log", "info", "warn", "error", "debug"]) {
    original[m] = console[m];
    console[m] = (...a) => seen.push(a.join(" "));
  }
  try {
    await C.checkCertificate(stub(new Error("boom ELT-2026-0481")).deps, "ELT-2026-0481");
    await C.getCertificateByToken(stub(new Response("{}", { status: 500 })).deps, TOKEN);
  } finally {
    for (const m of Object.keys(original)) console[m] = original[m];
  }
  assert.deepEqual(seen, []);
  const source = readFileSync(
    join(WEB, "src", "functions", "recognition", "client.function.ts"),
    "utf8",
  );
  assert.equal(/console\./.test(source), false, "no console call in the client");
  const server = readFileSync(
    join(WEB, "src", "functions", "recognition", "server.function.ts"),
    "utf8",
  );
  assert.equal(/console\./.test(server), false);
});

test("maskPrivatePath: the number and the token never reach analytics or an error report", () => {
  assert.equal(P.maskPrivatePath(`/c/${TOKEN}`), "/c/:token");
  assert.equal(P.maskPrivatePath(`/ar/c/${TOKEN}`), "/ar/c/:token");
  assert.equal(P.maskPrivatePath("/check/ELT-2026-0481"), "/check/:number");
  assert.equal(P.maskPrivatePath("/zh-hans/check/ELT-2026-0481?x=1"), "/zh-hans/check/:number");
  // The pay link token, the join token, the share token and the signing id are credentials too.
  assert.equal(P.maskPrivatePath(`/pay/${TOKEN}`), "/pay/:token");
  assert.equal(P.maskPrivatePath(`/ar/pay/${TOKEN}?redirect_status=succeeded#x`), "/ar/pay/:token");
  assert.equal(P.maskPrivatePath(`/pay/${TOKEN}/`), "/pay/:token/");
  assert.equal(P.maskPrivatePath("/join/abc"), "/join/:token");
  assert.equal(P.maskPrivatePath("/zh-hans/join/abc?email=a%40b.c"), "/zh-hans/join/:token");
  assert.equal(P.maskPrivatePath("/join/abc#frag"), "/join/:token");
  assert.equal(P.maskPrivatePath("/s/abc123"), "/s/:token");
  assert.equal(P.maskPrivatePath("/fr/s/abc123/"), "/fr/s/:token/");
  assert.equal(P.maskPrivatePath("/documents/sign/doc_123"), "/documents/sign/:id");
  assert.equal(P.maskPrivatePath("/ar/documents/sign/doc_123?x=1#y"), "/ar/documents/sign/:id");
  assert.equal(P.maskPrivatePath("/Pay/abc"), "/pay/:token");
  // The account deletion link (ACA-2557): its token can delete the account.
  assert.equal(P.maskPrivatePath(`/delete-account/${TOKEN}`), "/delete-account/:token");
  assert.equal(P.maskPrivatePath(`/ar/delete-account/${TOKEN}?x=1#y`), "/ar/delete-account/:token");
  assert.equal(P.maskPrivatePath("/legal/delete-account"), "/legal/delete-account");
  assert.equal(P.maskPrivatePath("/auth/magic?token=abcdefgh12"), "/auth/magic");
  assert.equal(P.maskPrivatePath("/ar/auth/magic?token=abcdefgh12#x"), "/ar/auth/magic");
  assert.equal(P.maskPrivatePath("/pay"), "/pay");
  assert.equal(P.maskPrivatePath("/payroll/abc"), "/payroll/abc");
  assert.equal(P.maskPrivatePath("/joined/abc"), "/joined/abc");
  assert.equal(P.maskPrivatePath("/documents/sign"), "/documents/sign");
  assert.equal(P.maskPrivatePath("/pricing?plan=a"), "/pricing?plan=a");
  assert.equal(P.maskPrivatePath("/check"), "/check");
  assert.equal(P.maskPrivatePath("/pricing"), "/pricing");
  assert.equal(P.maskPrivatePath("/checkout/abc"), "/checkout/abc");
  assert.equal(
    P.maskPrivateUrl(`https://academorix.com/c/${TOKEN}?utm=x#y`),
    "https://academorix.com/c/:token",
  );
  assert.equal(P.maskPrivateUrl("/check/ELT-1234"), "/check/:number");
  assert.equal(
    P.maskPrivateUrl(`https://academorix.com/pay/${TOKEN}?redirect_status=succeeded`),
    "https://academorix.com/pay/:token",
  );
  assert.equal(
    P.maskPrivateUrl("https://academorix.com/en/join/abc#x"),
    "https://academorix.com/en/join/:token",
  );
  assert.equal(P.maskPrivateUrl("/documents/sign/doc_1"), "/documents/sign/:id");
});

test("isPrivatePath: every private form, with a language prefix, query, hash and trailing slash", () => {
  const T = "Xk3_aB9-LmN0pQ";
  for (const route of ["c", "check", "pay", "join", "s", "documents/sign", "delete-account"]) {
    for (const prefix of ["", "/ar", "/fr", "/zh-hans", "/pt-br"]) {
      for (const tail of ["", "/", "?x=1", "#h", "/?x=1#h", "?redirect_status=succeeded#x"]) {
        const path = `${prefix}/${route}/${T}${tail}`;
        assert.equal(P.isPrivatePath(path), true, path);
      }
    }
  }
  for (const p of [
    "/auth/magic",
    "/auth/magic/",
    "/auth/magic?token=abcdefgh12",
    "/ar/auth/magic#x",
    // ACA-2952 v1: the fragment forms of the family invite and the deletion link (`#token=…`) are
    // private pages too: a destination library reads the fragment with `location.href`.
    "/join",
    "/join#token=abcdefgh12",
    "/ar/join/?ref=AB12#token=abcdefgh12",
    "/delete-account",
    "/fr/delete-account#token=abcdefgh12",
  ])
    assert.equal(P.isPrivatePath(p), true, p);
  assert.equal(P.isPrivatePath("/Pay/abc"), true);
  // ACA-2952 u5: the pay link's fragment form is a private page too.
  for (const p of ["/pay", "/pay#token=abc", "/ar/pay?redirect_status=succeeded"])
    assert.equal(P.isPrivatePath(p), true, p);
  for (const p of [
    "",
    "/",
    "/ar",
    "/pricing",
    "/pricing?plan=a",
    "/check",
    "/check/",
    "/ar/check",
    "/s",
    "/c",
    "/documents/sign",
    "/payroll/abc",
    "/joined/abc",
    "/checkout/abc",
    "/auth/magical",
    "/auth/sign-in",
    "/legal/privacy",
    "/joined",
    "/delete-accounts",
    "/legal/delete-account",
    "/ar/legal/delete-account",
  ])
    assert.equal(P.isPrivatePath(p), false, p);
  // One source of truth: a path is private exactly when masking changes it or it is the magic link.
  for (const p of ["/pay/abc", "/ar/s/abc", "/check/1", "/pricing", "/check", "/documents/sign/x"])
    assert.equal(P.isPrivatePath(p), P.maskPrivatePath(p) !== p, p);
});

test("isPrivatePath and maskPrivatePath: the way a path is written does not make a private page public", () => {
  const T = "Xk3_aB9-LmN0pQ";
  const cases = [
    // repeated slashes
    [`//pay/${T}`, "/pay/:token"],
    [`///ar//pay///${T}`, "/ar/pay/:token"],
    [`/pay//${T}`, "/pay/:token"],
    // percent-encoded letters, in the route and in the language prefix
    [`/%70ay/${T}`, "/pay/:token"],
    [`/%50AY/${T}`, "/pay/:token"],
    [`/%61r/%6Aoin/${T}`, "/ar/join/:token"],
    [`/documents/%73ign/${T}`, "/documents/sign/:id"],
    // an encoded slash inside a segment
    [`/pay%2F${T}`, "/pay/:token"],
    [`%2Fpay%2F${T}`, "/pay/:token"],
    [`/documents%2Fsign%2Fdoc_1`, "/documents/sign/:id"],
    // case: Next paths are case-sensitive, a case-insensitive match is the safe side
    [`/PAY/${T}`, "/pay/:token"],
    [`/Documents/Sign/doc_1`, "/documents/sign/:id"],
    // trailing slash, query, hash
    [`/pay/${T}/`, "/pay/:token/"],
    [`//pay/${T}/?redirect_status=succeeded#x`, "/pay/:token/"],
    // dot segments, plain and encoded
    [`/./pay/${T}`, "/pay/:token"],
    [`/a/../pay/${T}`, "/pay/:token"],
    [`/pay/./${T}`, "/pay/:token"],
    [`/x/%2e%2e/pay/${T}`, "/pay/:token"],
    [`/ar/./s/${T}`, "/ar/s/:token"],
    // a malformed escape keeps the raw segment, and the rest is still tested
    [`/pay/%E0%A4%A`, "/pay/:token"],
    [`/%zz/../pay/${T}`, "/pay/:token"],
  ];
  for (const [path, masked] of cases) {
    assert.equal(P.isPrivatePath(path), true, path);
    assert.equal(P.maskPrivatePath(path), masked, path);
    assert.equal(P.maskPrivatePath(path).includes(T), false, path);
  }
  assert.equal(P.isPrivatePath("//auth//magic?token=abcdefgh12"), true);
  assert.equal(P.maskPrivatePath("//%61uth/magic?token=abcdefgh12"), "/auth/magic");
  assert.equal(P.isPrivatePath("/./auth/magic/"), true);
  // ACA-2952 u5: `/pay` alone is the pay link's fragment form, a private page however it is written.
  for (const p of ["/a/../pay", "/pay%2F", "//pay", "/%70ay#token=x"])
    assert.equal(P.isPrivatePath(p), true, p);
  // Public paths stay public and come back unchanged, however they are written.
  for (const p of [
    "//pricing",
    "/%70ricing",
    "/pay/../pricing",
    "/%zz",
    "//check",
    "/payroll//abc",
    "/%70ayroll/abc",
  ]) {
    assert.equal(P.isPrivatePath(p), false, p);
    assert.equal(P.maskPrivatePath(p), p, p);
  }
});

test("formatDay and formatMoment: Latin digits, the page's language, day first in English", () => {
  assert.equal(F.formatDay("2026-11-02", "en"), "2 Nov 2026");
  assert.equal(F.formatDay("nope", "en"), "");
  assert.equal(F.formatMoment(new Date("2026-11-14T06:42:00Z"), "en"), "Sat 14 Nov 2026, 10:42");
  assert.match(F.formatDay("2026-11-02", "ar"), /^[\d\s]*[^\d]*2026$|2026/);
  for (const lang of ["ar", "fa", "ur", "hi", "bn"]) {
    const s =
      F.formatDay("2026-11-02", lang) + F.formatMoment(new Date("2026-11-14T06:42:00Z"), lang);
    assert.equal(/[٠-٩۰-۹०-९০-৯]/.test(s), false, `${lang} uses Latin digits`);
  }
});

test("the routes: noindex, no Referer, never prerendered, generic metadata, a masked address", () => {
  const route = readFileSync(
    join(WEB, "src", "components", "land", "routes", "certificate-route.tsx"),
    "utf8",
  );
  assert.match(route, /robots: \{ index: false, follow: false \}/);
  assert.match(route, /referrer: "no-referrer"/);
  const meta = route.slice(
    route.indexOf("async function metadata"),
    route.indexOf("/** What the service said"),
  );
  assert.equal(
    /number|token|checkNumber|checkToken|openGraph/.test(meta.replace(/\/\*\*.*?\*\//gs, "")),
    false,
  );
  for (const page of ["check/page.tsx", "check/[number]/page.tsx", "c/[token]/page.tsx"]) {
    const src = readFileSync(join(WEB, "src", "app", "[locale]", ...page.split("/")), "utf8");
    assert.match(src, /dynamic = "force-dynamic"/, page);
    assert.equal(/generateStaticParams/.test(src), false, page);
  }
  const config = readFileSync(join(WEB, "next.config.mjs"), "utf8");
  assert.match(config, /"Referrer-Policy", value: "no-referrer"/);
  assert.match(config, /"\/check\/:number",\s+"\/c\/:token"/);
  const analytics = readFileSync(
    join(WEB, "src", "components", "analytics", "analytics.tsx"),
    "utf8",
  );
  assert.match(analytics, /maskPrivatePath/);
});

test("the check form: the button is pending while the answer loads, and the states keep a way to try again", () => {
  const form = readFileSync(
    join(WEB, "src", "components", "land", "sections", "flows", "certificate-form.tsx"),
    "utf8",
  );
  // One press, one check: pending while navigating, a second submit is ignored.
  assert.match(form, /useTransition\(\)/);
  // The press navigates by a full page load (F31), which the transition does not cover, so the button is
  // pending while the transition runs AND while the page is leaving; both guard a second submit.
  assert.match(form, /isPending=\{checking \|\| leaving\}/);
  assert.match(form, /if \(blocked \|\| checking \|\| leaving \|\| inFlight\.current\) return;/);
  // A ref set synchronously in `submit` closes the gap before the transition state renders.
  assert.match(form, /inFlight\.current = true;\s*startChecking/);
  assert.match(form, /if \(!checking && !leaving\) inFlight\.current = false;/);
  // Too many tries disables the field and the button until the countdown ends.
  assert.match(form, /isDisabled=\{blocked\}/);
  // Not found, too many tries and "not available" all draw the form again (retry) under one h1.
  const view = readFileSync(
    join(WEB, "src", "components", "land", "sections", "flows", "certificate-check.tsx"),
    "utf8",
  );
  for (const kind of ["limited", "unavailable"])
    assert.match(view, new RegExp(`view\\.kind === "${kind}"`));
  assert.equal((view.match(/<CertificateForm/g) ?? []).length >= 5, true);
  assert.equal((view.match(/<Title as="h1"/g) ?? []).length, 1);
});
