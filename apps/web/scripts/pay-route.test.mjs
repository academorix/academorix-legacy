/**
 * Row 2.59: `/pay/<token>` is the hosted invoice payment link. The token is the credential, so
 * the page never puts it in metadata, is `noindex` with no Referer, and only ever forwards it to
 * commerce's public pay-link endpoints from the server. Card data goes to Stripe.js loaded from
 * js.stripe.com on the academy's connected account; nothing on the page marks an invoice paid.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const WEB = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const read = (...p) => readFileSync(join(WEB, ...p), "utf8");

test("/pay/[token] is a dynamic, noindex, no-referrer page whose metadata ignores the token", () => {
  const page = read("app", "[locale]", "pay", "[token]", "page.tsx");
  assert.match(page, /payRoute\(\)/);
  assert.match(page, /dynamicParams = true/);
  const route = read("components", "pay", "pay-route.tsx");
  assert.match(route, /robots: \{ index: false, follow: false \}/);
  assert.match(route, /referrer: "no-referrer"/);
  const meta = route.slice(route.indexOf("generateMetadata"), route.indexOf("async Page"));
  assert.equal(/token|resolvePayLink|openGraph/.test(meta), false);
});

test("labels exist for every locale", () => {
  const route = read("components", "pay", "pay-route.tsx");
  for (const l of ["en", "ar", "ru"]) assert.match(route, new RegExp(`\\n  ${l}: \\{`));
});

test("the server talks only to commerce's public pay-link endpoints, uncached", () => {
  const api = read("lib", "pay", "api.ts");
  assert.match(api, /\/commerce\/pay-links\/\$\{encodeURIComponent\(token\)\}\$\{path\}/);
  assert.match(api, /"Idempotency-Key"/);
  assert.equal(/revalidate/.test(api), false, "a paid link must stop working at once");
  // Same shape as commerce's TOKEN: 32 random bytes, base64url.
  assert.match(api, /PAY_TOKEN = \/\^\[A-Za-z0-9_-\]\{43\}\$\//);
  const intent = read("app", "api", "pay", "[token]", "intent", "route.ts");
  assert.match(intent, /createPayIntent/);
  assert.match(intent, /no-store/);
});

test("the card step loads Stripe.js from Stripe on the connected account and never settles", () => {
  const form = read("components", "pay", "pay-form.tsx");
  assert.match(form, /src="https:\/\/js\.stripe\.com\/v3\/"/);
  assert.match(form, /stripeAccount: intent\.stripeAccountId/);
  assert.match(form, /NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY/);
  assert.equal(/sk_(test|live)_|pk_(test|live)_[A-Za-z0-9]/.test(form), false, "no key in source");
});

test("the Worker sends the edge proof on the share and pay calls, and never follows a redirect", () => {
  const edge = read("lib", "edge-headers.ts");
  assert.match(edge, /process\.env\.EDGE_WORKER_SHARED_SECRET/);
  assert.match(edge, /"X-Academorix-Edge-Proof"/);
  assert.equal(/NEXT_PUBLIC_/.test(edge), false, "the proof is server-only");
  for (const f of [
    ["lib", "pay", "api.ts"],
    ["lib", "share", "resolve.ts"],
  ]) {
    const src = read(...f);
    assert.match(src, /edgeForwardHeaders\(\)/, f.join("/"));
    assert.match(src, /redirect: "manual"/, f.join("/"));
  }
  assert.match(read("lib", "forms", "persist.ts"), /redirect: "manual"/);
});

/* ── the states of the page (board PayLinkPage) ─────────────────────────────────────────────── */

const state = await import("../lib/pay/state.ts");
const { formatPrice } = await import("../lib/marketing/prices/money.ts");

test("each answer of the server picks its state view; an unknown redirect status is the error view", () => {
  const { payState } = state;
  // The link is live and nothing came back from Stripe: the invoice and the card step.
  assert.equal(payState(null, true), "ready");
  // Stripe's return trip decides paid and processing, whatever the link now resolves to.
  for (const live of [true, false]) {
    assert.equal(payState("succeeded", live), "paid");
    assert.equal(payState("processing", live), "processing");
  }
  // A failed charge returns to the card step; a dead link is "no longer valid".
  assert.equal(payState("requires_payment_method", true), "declined");
  assert.equal(payState("failed", true), "declined");
  assert.equal(payState("requires_payment_method", false), "gone");
  assert.equal(payState(null, false), "gone");
  // Never guessed: a value the page does not know is an error, never paid.
  for (const odd of ["requires_action", "SUCCEEDED", "paid", "x", "%00"]) {
    assert.equal(payState(odd, true), "error", odd);
    assert.equal(payState(odd, false), "error", odd);
  }
  // A repeated query value counts once, an empty one not at all.
  assert.equal(state.redirectStatusOf(["succeeded", "failed"]), "succeeded");
  assert.equal(state.redirectStatusOf(""), null);
  assert.equal(state.redirectStatusOf(undefined), null);
});

test("the page draws exactly one view per state and never prints a status it computed", () => {
  const route = read("components", "pay", "pay-route.tsx");
  assert.match(route, /payState\(returned, view !== null\)/);
  for (const tone of ["paid", "processing", "gone", "error"])
    assert.match(route, new RegExp(`<PayNotice tone="${tone}"`), tone);
  assert.match(route, /declined=\{state === "declined"\}/);
  // The notice for a dead link also covers a link that resolved to nothing.
  assert.match(route, /state === "gone" \|\| !view/);
  const notice = read("components", "pay", "pay-notice.tsx");
  assert.match(notice, /role=\{tone === "gone" \|\| tone === "error" \? "alert" : "status"\}/);
  const form = read("components", "pay", "pay-form.tsx");
  assert.match(form, /tone="notSetUp"/);
  assert.match(form, /role="alert"/);
  assert.match(form, /aria-busy="true"/);
});

test("the amount is the integer minor units from the answer, printed with the code and two decimals", () => {
  assert.equal(formatPrice({ amountMinor: 50000, currency: "AED" }), "AED 500.00");
  assert.equal(formatPrice({ amountMinor: 24900, currency: "AED" }), "AED 249.00");
  assert.equal(formatPrice({ amountMinor: 5, currency: "AED" }), "AED 0.05");
  assert.equal(formatPrice({ amountMinor: 123456, currency: "USD" }), "USD 1,234.56");
  const route = read("components", "pay", "pay-route.tsx");
  assert.match(route, /formatPrice\(view\.amountDue\)/);
  assert.equal(/formatMoney|NumberFormat\([^)]*currency/.test(route), false, "one money function");
  // The amount is read in order inside a right-to-left line, and the date keeps Latin digits.
  assert.match(route, /<bdi>\{amount\}<\/bdi>/);
  assert.match(route, /en-GB-u-nu-latn|intlTag\(locale\)/);
});

test("Arabic and Russian carry every word of every state; the other languages read English", () => {
  const route = read("components", "pay", "pay-route.tsx");
  const keys = [
    "goneTitle",
    "goneBody",
    "paidTitle",
    "paidBody",
    "processingTitle",
    "processingBody",
    "errorTitle",
    "errorBody",
    "back",
    "notSetUpTitle",
    "notSetUpBody",
    "failed",
    "loadFailedTitle",
    "loadFailedBody",
    "retry",
    "cardLabel",
    "loading",
    "secure",
  ];
  const table = route.slice(route.indexOf("const PAY_LABELS"), route.indexOf("type Params"));
  const blocks = { en: [], ar: [], ru: [] };
  const at = (l) => table.indexOf(`\n  ${l}: {`);
  const cut = { en: [at("en"), at("ar")], ar: [at("ar"), at("ru")], ru: [at("ru"), table.length] };
  for (const l of Object.keys(blocks)) {
    const text = table.slice(...cut[l]);
    for (const k of keys) assert.match(text, new RegExp(`\\b${k}:`), `${l}.${k}`);
    blocks[l] = text;
  }
  // Arabic words are Arabic, Russian words are Russian (not the English copied over).
  assert.match(blocks.ar, /[؀-ۿ]{3,}/);
  assert.match(blocks.ru, /[Ѐ-ӿ]{3,}/);
  assert.equal(/errorTitle: "[A-Za-z ']+"/.test(blocks.ar + blocks.ru), false);
  // Right to left: the page uses logical properties only (check-rtl runs in lint) and the
  // summary rows flow with the page direction.
  const css = read("styles", "land", "flows.css");
  const pay = css.slice(css.indexOf(".pay {"), css.indexOf("/* ── consent banner"));
  assert.equal(
    /\b(margin|padding|border)-(left|right)\b|text-align:\s*(left|right)/.test(pay),
    false,
  );
});

test("the plain public shell: the page asks for it, the stylesheet strips the marketing chrome", () => {
  assert.match(read("components", "land", "shell", "plain-shell.tsx"), /data-plain-shell/);
  assert.match(read("components", "pay", "pay-route.tsx"), /<PlainShell \/>/);
  const css = read("styles", "land", "flows.css");
  const rule = css.slice(
    css.indexOf("plain public shell"),
    css.indexOf("@layer components", css.indexOf("plain public shell")),
  );
  for (const hidden of [
    ".ld-annc",
    ".ld-header nav",
    ".lk-head-cta",
    "[data-shell-menu]",
    ".ld-chat-dock",
  ])
    assert.ok(rule.includes(hidden), hidden);
  // The language menu stays at every width.
  assert.ok(rule.includes("[data-shell-lang]"));
  assert.match(read("components", "land", "shell", "language-menu.tsx"), /data-shell-lang/);
  assert.match(read("components", "land", "shell", "mobile-menu.tsx"), /data-shell-menu/);
});

test("Stripe is told a language it knows, or lets the browser choose", () => {
  const { stripeLocale, crestInitials } = state;
  assert.equal(stripeLocale("ar"), "ar");
  assert.equal(stripeLocale("pt-br"), "pt-BR");
  assert.equal(stripeLocale("zh-hans"), "zh");
  for (const l of ["hi", "ur", "bn", "ml", "fa"]) assert.equal(stripeLocale(l), "auto", l);
  assert.equal(crestInitials("Elite Sports Academy"), "ES");
  assert.equal(crestInitials("Falcons"), "F");
});

test("the card step: a missing key is not set up, a failed load has a retry, the rest waits or works", () => {
  const { cardStep } = state;
  const on = { configured: true, failed: false, mounted: false };
  assert.equal(cardStep(on), "loading");
  assert.equal(cardStep({ ...on, mounted: true }), "ready");
  assert.equal(cardStep({ ...on, failed: true }), "loadFailed");
  // No key is a build fact a retry cannot fix; it outranks a failed load.
  assert.equal(cardStep({ ...on, configured: false }), "notSetUp");
  assert.equal(cardStep({ configured: false, failed: true, mounted: false }), "notSetUp");
});

test("the card form never leaves the pay button pending, and a failed load says so with a retry", () => {
  const form = read("components", "pay", "pay-form.tsx");
  // Stripe.js blocked or offline, or no intent: the error notice with a retry, not "not set up".
  assert.match(form, /onError=\{\(\) => setLoadFailed\(true\)\}/);
  assert.match(form, /step === "loadFailed"/);
  assert.match(form, /<PayNotice tone="error" title=\{labels\.loadFailedTitle\}>/);
  assert.match(form, /window\.location\.reload\(\)/);
  // confirmPayment that throws (offline) still clears the pending state and shows the decline line.
  const pay = form.slice(form.indexOf("async function pay()"), form.indexOf("const step ="));
  assert.match(
    pay,
    /try \{[\s\S]*confirmPayment[\s\S]*\} catch \{[\s\S]*setError\(labels\.failed\)[\s\S]*\} finally \{\s*setPending\(false\)/,
  );
  // The pay button is disabled until the card form is mounted, and pending while it confirms.
  assert.match(form, /isDisabled=\{step !== "ready"\}/);
  assert.match(form, /isPending=\{pending\}/);
});
