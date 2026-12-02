/**
 * Row 2.59: `/pay#token=…` is the hosted invoice payment link (ACA-2952 u5: the token in the
 * FRAGMENT; an older `/pay/<token>` redirects once to it). The token is the credential, so the page
 * never puts it in metadata or an address, is `noindex` with no Referer, and the site's server only
 * ever forwards it, in a BODY, to commerce's public pay-link endpoints. Card data goes to Stripe.js
 * loaded from js.stripe.com on the academy's connected account; nothing on the page marks an
 * invoice paid.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import "../../../../../packages/academorix/cli/src/core/scripts/structure/ts-resolve.script.mjs";

const WEB = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const read = (...p) => readFileSync(join(WEB, ...p), "utf8");

test("/pay/[token] is a dynamic, noindex, no-referrer page whose metadata ignores the token", () => {
  const page = read("src", "app", "[locale]", "pay", "[token]", "page.tsx");
  assert.match(page, /payRoute\(\)/);
  assert.match(page, /dynamicParams = true/);
  const route = read("src", "components", "pay", "pay-route.tsx");
  assert.match(route, /robots: \{ index: false, follow: false \}/);
  assert.match(route, /referrer: "no-referrer"/);
  const meta = route.slice(route.indexOf("generateMetadata"), route.indexOf("async Page"));
  assert.equal(/token|resolvePayLink|openGraph/.test(meta), false);
  // ACA-2952 u5: an older path link is ONE redirect to the fragment form, the Stripe query kept.
  assert.match(
    route,
    /redirect\(\s*`\$\{localePath\("\/pay", locale\)\}\$\{q \? `\?\$\{q\}` : ""\}#\$\{new URLSearchParams\(\{ token \}\)/,
  );
  assert.match(read("src", "app", "[locale]", "pay", "page.tsx"), /payRoute\(\)/);
});

test("labels exist for every locale", () => {
  const route = read("src", "components", "pay", "pay-route.tsx");
  for (const l of ["en", "ar", "ru"]) assert.match(route, new RegExp(`\\n  ${l}: \\{`));
});

test("the server talks only to commerce's public pay-link endpoints, uncached, the token in the body", () => {
  const api = read("src", "functions", "pay", "api.function.ts");
  // ACA-2952 u5: POST /commerce/pay-links/view and /intent, the token in the BODY, never the path.
  assert.match(api, /\$\{origin\}\/commerce\/pay-links\$\{path\}/);
  assert.match(api, /path: "\/view" \| "\/intent"/);
  assert.match(api, /method: "POST"/);
  assert.match(api, /body: JSON\.stringify\(\{ token \}\)/);
  assert.equal(/encodeURIComponent\(token\)/.test(api), false, "no token in an API path");
  assert.match(api, /"Idempotency-Key"/);
  assert.equal(/revalidate/.test(api), false, "a paid link must stop working at once");
  // Same shape as commerce's TOKEN: 32 random bytes, base64url.
  assert.match(api, /PAY_TOKEN = \/\^\[A-Za-z0-9_-\]\{43\}\$\//);
  // The site's own routes take the token in the body too; the path route is gone.
  const intent = read("src", "app", "api", "pay", "intent", "route.ts");
  assert.match(intent, /createPayIntent\(token\)/);
  assert.match(intent, /no-store/);
  const view = read("src", "app", "api", "pay", "view", "route.ts");
  assert.match(view, /resolvePayLink\(token\)/);
  assert.match(view, /no-store/);
  for (const r of [intent, view]) assert.match(r, /await req\.json\(\)/);
  assert.throws(() => read("src", "app", "api", "pay", "[token]", "intent", "route.ts"));
});

test("the card step loads Stripe.js from Stripe on the connected account and never settles", () => {
  const form = read("src", "components", "pay", "pay-form.tsx");
  assert.match(form, /src="https:\/\/js\.stripe\.com\/v3\/"/);
  assert.match(form, /stripeAccount: intent\.stripeAccountId/);
  assert.match(form, /NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY/);
  assert.equal(/sk_(test|live)_|pk_(test|live)_[A-Za-z0-9]/.test(form), false, "no key in source");
});

test("the Worker sends the edge proof on the share and pay calls, and never follows a redirect", () => {
  const edge = read("src", "functions", "edge-headers.function.ts");
  assert.match(edge, /process\.env\.EDGE_WORKER_SHARED_SECRET/);
  assert.match(edge, /"X-Academorix-Edge-Proof"/);
  assert.equal(/NEXT_PUBLIC_/.test(edge), false, "the proof is server-only");
  for (const f of [
    ["src", "functions", "pay", "api.function.ts"],
    ["src", "functions", "share", "resolve.function.ts"],
  ]) {
    const src = read(...f);
    assert.match(src, /edgeForwardHeaders\(\)/, f.join("/"));
    assert.match(src, /redirect: "manual"/, f.join("/"));
  }
  assert.match(read("src", "functions", "forms", "persist.function.ts"), /redirect: "manual"/);
});

/* ── the states of the page (board PayLinkPage) ─────────────────────────────────────────────── */

const state = await import("../../src/functions/pay/state.function.ts");
const { formatPrice } = await import("../../src/constants/marketing/prices/money.constant.ts");

test("each answer of the server picks its state view; an unknown redirect status is the error view", () => {
  const { payState } = state;
  // The link is live and nothing came back from Stripe: the invoice and the card step.
  assert.equal(payState(null, true), "ready");
  // Stripe's return trip decides processing whatever the link resolves to; "succeeded" is "paid" only
  // once the link is closed (the invoice settled): on a live link, where anyone can type the query,
  // the page says no more than "confirming" (follow-up 12).
  for (const live of [true, false]) assert.equal(payState("processing", live), "processing");
  assert.equal(payState("succeeded", false), "paid");
  assert.equal(payState("succeeded", true), "processing");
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
  // ACA-2952 u5: the browser part (PayOpen) draws the states once it holds the token.
  const route = read("src", "components", "pay", "pay-open.tsx");
  assert.match(route, /payState\(returned, display !== null\)/);
  for (const tone of ["paid", "processing", "gone", "error"])
    assert.match(route, new RegExp(`<PayNotice tone="${tone}"`), tone);
  assert.match(route, /declined=\{state === "declined"\}/);
  // The notice for a dead link also covers a link that resolved to nothing.
  assert.match(route, /state === "gone" \|\| !display/);
  const notice = read("src", "components", "pay", "pay-notice.tsx");
  assert.match(notice, /role=\{tone === "gone" \|\| tone === "error" \? "alert" : "status"\}/);
  const form = read("src", "components", "pay", "pay-form.tsx");
  assert.match(form, /tone="notSetUp"/);
  assert.match(form, /role="alert"/);
  assert.match(form, /aria-busy="true"/);
});

test("the amount is the integer minor units from the answer, printed with the code and two decimals", () => {
  assert.equal(formatPrice({ amountMinor: 50000, currency: "AED" }), "AED 500.00");
  assert.equal(formatPrice({ amountMinor: 24900, currency: "AED" }), "AED 249.00");
  assert.equal(formatPrice({ amountMinor: 5, currency: "AED" }), "AED 0.05");
  assert.equal(formatPrice({ amountMinor: 123456, currency: "USD" }), "USD 1,234.56");
  // ACA-2952 u5: the site's `POST /api/pay/view` formats the amount; the browser page prints it.
  const view = read("src", "app", "api", "pay", "view", "route.ts");
  assert.match(view, /formatPrice\(view\.amountDue\)/);
  const route = read("src", "components", "pay", "pay-route.tsx");
  const open = read("src", "components", "pay", "pay-open.tsx");
  for (const src of [view, route, open])
    assert.equal(/formatMoney|NumberFormat\([^)]*currency/.test(src), false, "one money function");
  // The amount is read in order inside a right-to-left line, and the date keeps Latin digits.
  assert.match(open, /<bdi>\{display\.amountLabel\}<\/bdi>/);
  assert.match(route, /en-GB-u-nu-latn|intlTag\(locale\)/);
});

test("Arabic and Russian carry every word of every state; the other languages read English", () => {
  const route = read("src", "components", "pay", "pay-route.tsx");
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
  const css = read("src", "styles", "land", "flows.css");
  const pay = css.slice(css.indexOf(".pay {"), css.indexOf("/* ── consent banner"));
  assert.equal(
    /\b(margin|padding|border)-(left|right)\b|text-align:\s*(left|right)/.test(pay),
    false,
  );
});

test("the plain public shell: the page asks for it, the stylesheet strips the marketing chrome", () => {
  assert.match(read("src", "components", "land", "shell", "plain-shell.tsx"), /data-plain-shell/);
  assert.match(read("src", "components", "pay", "pay-route.tsx"), /<PlainShell \/>/);
  const css = read("src", "styles", "land", "flows.css");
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
  assert.match(read("src", "components", "land", "shell", "header.tsx"), /data-shell-lang/);
  assert.match(read("src", "components", "land", "shell", "mobile-menu.tsx"), /data-shell-menu/);
});

test("Stripe is told a language it knows, or lets the browser choose", () => {
  const { stripeLocale } = state;
  assert.equal(stripeLocale("ar"), "ar");
  assert.equal(stripeLocale("pt-br"), "pt-BR");
  assert.equal(stripeLocale("zh-hans"), "zh");
  for (const l of ["hi", "ur", "bn", "ml", "fa"]) assert.equal(stripeLocale(l), "auto", l);
});

test("the crest's letters are the one shared rule (@academorix/ui/names), not a copy", () => {
  // An academy is not a person, so its crest keeps letters, from initialsOf (CTO, 27 Nov).
  assert.equal("crestInitials" in state, false);
  // ACA-2952 u5: the site's `POST /api/pay/view` makes the letters; the page prints them.
  const view = read("src", "app", "api", "pay", "view", "route.ts");
  assert.match(view, /import \{ initialsOf \} from "@academorix\/ui\/names";/);
  assert.match(view, /initialsOf\(view\.academy\.name\)/);
  assert.match(read("src", "components", "pay", "pay-open.tsx"), /\{academy\.initials\}/);
});

test("every failure ends in a way out, and an unknown confirmation never leaves Pay live (follow-ups 9 to 11)", () => {
  const form = read("src", "components", "pay", "pay-form.tsx");
  // 9: no skeleton that stays: the intent request and the whole card step have a time limit, and
  // Stripe.js that says "ready" with no `window.Stripe` is a load failure, not a silent return.
  assert.match(form, /signal: AbortSignal\.timeout\(INTENT_TIMEOUT_MS\)/);
  assert.match(form, /window\.setTimeout\(\(\) => setLoadFailed\(true\), LOAD_TIMEOUT_MS\)/);
  assert.match(
    form,
    /onReady=\{\(\) => \(window\.Stripe \? setScriptReady\(true\) : setLoadFailed\(true\)\)\}/,
  );
  // 10 and 11: a thrown confirmation turns Pay off and offers the reload; Stripe's own words are
  // shown only for card and validation errors, everything else is the page's own line.
  assert.match(form, /setUnknown\(true\);\s*setError\(labels\.confirmUnknown\);/);
  assert.match(form, /isDisabled=\{step !== "ready" \|\| unknown\}/);
  assert.match(form, /if \(!ready \|\| unknown\) return;/);
  assert.match(form, /PAYER_ERRORS = new Set\(\["card_error", "validation_error"\]\)/);
});

test("the pay card's buttons are the library's, with no hand-made height, corner or keyline (C-list item 5)", () => {
  const form = read("src", "components", "pay", "pay-form.tsx");
  assert.ok(
    !/h-12|shadow-\[0_0_0_1\.5px_var\(--keyline\)\]/.test(form),
    "no old height or keyline",
  );
  assert.ok(!/<Button[^>]*rounded-\(--radius\)/s.test(form), "no corner class on a button");
  assert.match(form, /className="pay-go w-full"/);
});
