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
