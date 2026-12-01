/*
 * The screen: words in en, ar and ru, the markup's states, the script's rules, the brand tokens
 * and bundled fonts, and the rules that keep this app small (no scopes, no secret, no database).
 */
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { contentSecurityPolicy, escapeHtml, renderPage } from "../src/core/page.ts";
import { LANGS, RTL, TEXTS, pickLang } from "../src/core/texts.ts";

const here = dirname(fileURLToPath(import.meta.url));
const project = join(here, "..");
const repo = join(project, "..", "..", "..", "..");
const read = (p) => readFileSync(join(project, p), "utf8");
const API = "https://api.academorix.test";

function walk(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.name === "node_modules" || e.name === ".wrangler"
      ? []
      : e.isDirectory()
        ? walk(join(dir, e.name))
        : [join(dir, e.name)],
  );
}

// --- words ---------------------------------------------------------------------------------

test("English, Arabic and Russian have exactly the same words", () => {
  assert.deepEqual([...LANGS], ["en", "ar", "ru"]);
  const keys = Object.keys(TEXTS.en).sort();
  for (const lang of LANGS) assert.deepEqual(Object.keys(TEXTS[lang]).sort(), keys, lang);
});

test("words follow the copy rules: plain, no dashes, no exclamation marks, placeholders kept", () => {
  const holes = (s) => (s.match(/\{[a-z]+\}/g) ?? []).sort().join();
  for (const lang of LANGS)
    for (const [key, value] of Object.entries(TEXTS[lang])) {
      assert.ok(value.trim(), `${lang} ${key}: empty`);
      assert.ok(!/[—–]/.test(value), `${lang} ${key}: a dash`);
      assert.ok(!/!/.test(value), `${lang} ${key}: an exclamation mark`);
      assert.equal(holes(value), holes(TEXTS.en[key]), `${lang} ${key}: placeholders`);
      if (/Academorix/.test(TEXTS.en[key]))
        assert.ok(value.includes("Academorix"), `${lang} ${key}`);
      // Written in their own script, never English left in place.
      if (lang !== "en" && /[a-z]{5}/.test(TEXTS.en[key]) && key !== "pageTitle" && key !== "brand")
        assert.notEqual(value, TEXTS.en[key], `${lang} ${key}: still English`);
    }
  for (const key of Object.keys(TEXTS.en)) {
    if (key === "pageTitle" || key === "brand") continue;
    assert.match(TEXTS.ar[key], /[؀-ۿ]/, `ar ${key}`);
    assert.match(TEXTS.ru[key], /[Ѐ-ӿ]/, `ru ${key}`);
  }
});

test("the language: Shopify's locale first, then the browser's, else English; only Arabic is right to left", () => {
  assert.equal(pickLang("ar", null), "ar");
  assert.equal(pickLang("ru-RU", null), "ru");
  assert.equal(pickLang("pt-BR", "ar,en;q=0.5"), "ar");
  assert.equal(pickLang(null, "de-DE,ru;q=0.8"), "ru");
  assert.equal(pickLang("zh-CN", null), "en");
  assert.equal(pickLang(null, null), "en");
  assert.deepEqual([...RTL], ["ar"]);
});

// --- markup --------------------------------------------------------------------------------

test("the page has the five states, each named, and only one is visible at first", () => {
  const html = renderPage({ lang: "en", apiKey: "client-x", apiOrigin: API });
  for (const view of ["checking", "idle", "waiting", "connected", "error"])
    assert.match(html, new RegExp(`id="view-${view}"[^>]*aria-labelledby="`), view);
  const visible = [...html.matchAll(/<section id="view-([a-z]+)"[^>]*?(hidden)?>/g)]
    .filter((m) => !m[2])
    .map((m) => m[1]);
  assert.deepEqual(visible, ["checking"]);
  assert.match(html, /<label for="shop">/);
  assert.match(html, /aria-live|role="status"/);
});

test("scripts: App Bridge from Shopify first, then this Worker's own file; the JSON block is data", () => {
  const html = renderPage({ lang: "ru", apiKey: "client-x", apiOrigin: API });
  const scripts = [...html.matchAll(/<script\b([^>]*)>/g)].map((m) => m[1]);
  assert.equal(scripts.length, 3);
  assert.match(scripts[0], /src="https:\/\/cdn\.shopify\.com\/shopifycloud\/app-bridge\.js"/);
  assert.ok(!/async|defer/.test(scripts[0]), "App Bridge loads first and synchronously");
  assert.match(scripts[1], /type="application\/json" id="texts"/);
  assert.match(scripts[2], /src="\/assets\/app\.js"/);
  // No other address in the whole page, and no inline handler.
  const addresses = [...html.matchAll(/https?:\/\/[^\s"'<>]+/g)].map((m) => m[0]);
  for (const a of addresses)
    assert.ok(
      a.startsWith("https://cdn.shopify.com/") || a.startsWith(API) || a === "https://shop.example",
      a,
    );
  assert.ok(!/\son[a-z]+=/i.test(html), "no inline event handler");
  assert.ok(!/<style\b|style="/i.test(html), "no inline style");
});

test("the words block cannot close its own tag and values are escaped", () => {
  const html = renderPage({ lang: "en", apiKey: 'x"><script>alert(1)</script>', apiOrigin: API });
  assert.ok(!html.includes("<script>alert(1)"));
  assert.equal(escapeHtml(`<a href="x">'&`), "&#60;a href=&#34;x&#34;&#62;&#39;&#38;");
});

test("the CSP allows exactly this app's own files, App Bridge, this Worker, the API and Shopify framing", () => {
  const csp = contentSecurityPolicy("shop-one.myshopify.com", API);
  const parts = Object.fromEntries(
    csp.split("; ").map((p) => [p.split(" ")[0], p.split(" ").slice(1).join(" ")]),
  );
  assert.equal(parts["default-src"], "'none'");
  assert.equal(parts["script-src"], "'self' https://cdn.shopify.com");
  assert.equal(parts["style-src"], "'self'");
  assert.equal(parts["font-src"], "'self'");
  assert.equal(parts["connect-src"], `'self' ${API}`);
  assert.equal(
    parts["frame-ancestors"],
    "https://admin.shopify.com https://shop-one.myshopify.com",
  );
  assert.equal(parts["base-uri"], "'none'");
  assert.ok(!/unsafe-/.test(csp));
  assert.equal(
    contentSecurityPolicy(null, API).match(/frame-ancestors ([^;]+)/)[1],
    "https://admin.shopify.com",
  );
});

// --- the script ----------------------------------------------------------------------------

test("app.js: plain script, no library, no storage or cookie, never builds markup from data", () => {
  const src = read("assets/assets/app.js");
  const code = src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
  assert.ok(
    !/innerHTML|outerHTML|insertAdjacentHTML|document\.write|eval\(|new Function/.test(code),
  );
  assert.ok(
    !/localStorage|sessionStorage|document\.cookie|indexedDB/.test(code),
    "code and poll live in memory only",
  );
  assert.ok(!/console\./.test(code), "nothing is logged");
  assert.ok(!/import |require\(/.test(code));
  // The handshake: the contract's public calls, without credentials.
  assert.ok(code.includes("/sites/connect/requests") && code.includes("/sites/connect/poll"));
  assert.ok(code.includes('credentials: "omit"'));
  assert.ok(code.includes('platform: "shopify"'));
  // The session token goes only to this Worker's own routes.
  assert.ok(code.includes("shopify.idToken"));
  for (const path of ["/api/status", "/api/connection", "/api/disconnect"])
    assert.ok(code.includes(path), path);
  // No dialogs: the Leave step is on the page.
  assert.ok(!/\b(alert|confirm|prompt)\(/.test(code));
});

test("every id the script reads exists in the markup", () => {
  const src = read("assets/assets/app.js");
  const html = renderPage({ lang: "en", apiKey: "client-x", apiOrigin: API });
  const ids = new Set([...src.matchAll(/\$\("([a-z-]+)"\)/g)].map((m) => m[1]));
  for (const view of ["checking", "idle", "waiting", "connected", "error"]) ids.add(`view-${view}`);
  for (const id of ids) assert.ok(html.includes(`id="${id}"`), `#${id}`);
  // Every word key the script names exists.
  for (const [, key] of src.matchAll(/(?:say|notice|fail)\("([A-Za-z]+)"/g))
    assert.ok(key in TEXTS.en, key);
  for (const [, key] of src.matchAll(/"((?:notice|error|health)[A-Z][A-Za-z]+)"/g))
    assert.ok(key in TEXTS.en, key);
});

// --- brand tokens and fonts ----------------------------------------------------------------

test("the colours and radii are the theming package's, copied exactly", () => {
  const theme = readFileSync(join(repo, "packages/figentra/theming/assets/css/theme.css"), "utf8");
  const app = read("assets/assets/app.css");
  const block = (css, open) => {
    const s = css.indexOf("{", css.indexOf(open));
    return css.slice(s + 1, css.indexOf("}", s));
  };
  const tokens = (b) =>
    Object.fromEntries([...b.matchAll(/--([a-z-]+): ([^;]+);/g)].map((m) => [m[1], m[2]]));
  const lightTheme = tokens(block(theme, ":root,\n.light"));
  const darkTheme = tokens(block(theme, '.dark,\n[data-theme="dark"]'));
  const lightApp = tokens(block(app, ":root {"));
  const darkApp = tokens(
    block(app.slice(app.indexOf("@media (prefers-color-scheme: dark)")), ":root {"),
  );
  assert.ok(Object.keys(lightApp).length >= 25);
  for (const [name, value] of Object.entries(lightApp))
    assert.equal(value, lightTheme[name], `light ${name}`);
  assert.ok(Object.keys(darkApp).length >= 20);
  for (const [name, value] of Object.entries(darkApp))
    assert.equal(value, darkTheme[name], `dark ${name}`);
});

test("the stylesheet: bundled fonts only, no other address, logical properties, every state", () => {
  const css = read("assets/assets/app.css");
  assert.ok(!/https?:\/\//.test(css), "no external address");
  for (const [, file] of css.matchAll(/url\("fonts\/([^"]+)"\)/g)) {
    assert.ok(existsSync(join(project, "assets", "assets", "fonts", file)), file);
    assert.ok(statSync(join(project, "assets", "assets", "fonts", file)).size > 1000, file);
  }
  for (const licence of ["barlow", "tajawal", "roboto"])
    assert.ok(existsSync(join(project, `assets/assets/fonts/LICENSE-${licence}.txt`)), licence);
  assert.ok(
    !/(margin|padding|border)-(left|right)|\b(left|right):|text-align: (left|right)/.test(css),
    "logical properties only",
  );
  assert.ok(
    /:focus-visible/.test(css) && /outline: 2px solid/.test(css) && /outline-offset: 2px/.test(css),
  );
  assert.ok(/@media \(hover: hover\)/.test(css), "hover on pointer devices only");
  assert.ok(/scale\(0\.98\)/.test(css) && /opacity: 0\.5/.test(css) && /aria-busy/.test(css));
  assert.ok(/prefers-reduced-motion/.test(css));
});

// --- what the app is not -------------------------------------------------------------------

test("no scopes, embedded, a placeholder client id, the two privacy topics, no secret value anywhere", () => {
  const app = read("shopify.app.toml");
  assert.match(app, /\[access_scopes\]\s*\nscopes\s*=\s*""/);
  assert.match(app, /^embedded = true$/m);
  assert.match(app, /client_id\s*=\s*"REPLACE_WITH_CLIENT_ID_FROM_app_config_link"/);
  assert.match(
    app,
    /compliance_topics = \["customers\/data_request", "customers\/redact", "shop\/redact"\]/,
  );
  assert.match(app, /uri = "\/webhooks\/compliance"/);
  assert.ok(!/client_secret/i.test(app));

  const wrangler = read("wrangler.jsonc");
  // The two names appear only in comments, never as a variable with a value.
  assert.ok(wrangler.includes("SHOPIFY_API_KEY") && wrangler.includes("SHOPIFY_API_SECRET"));
  assert.ok(!/"SHOPIFY_API_(KEY|SECRET)"\s*:/.test(wrangler), "no value for a secret name");
  assert.ok(
    !/kv_namespaces|d1_databases|r2_buckets|durable_objects/.test(wrangler),
    "no database or storage",
  );

  const secret =
    /(shpss_|shpat_|shpca_|shppa_|sk_(live|test)_|-----BEGIN|AKIA[0-9A-Z]{12}|client_secret\s*[:=]\s*["'][^"']{8,})/i;
  const wholeKey = /pk_(live|test)_[a-z]{2}\d_[A-Za-z0-9_-]{32}/;
  for (const abs of walk(project)) {
    if (abs.endsWith(".woff2") || abs.includes("/__tests__/")) continue;
    const text = readFileSync(abs, "utf8");
    const name = relative(project, abs);
    assert.ok(!secret.test(text), `${name}: a secret-looking value`);
    assert.ok(!wholeKey.test(text), `${name}: a whole key`);
    assert.ok(!/^SHOPIFY_API_(KEY|SECRET)\s*=\s*\S/m.test(text), `${name}: a name with a value`);
  }
  assert.ok(!existsSync(join(project, ".env")) && !existsSync(join(project, ".dev.vars")));
  // The env file patterns stay ignored.
  const ignore = read(".gitignore");
  for (const p of [".env", ".dev.vars", "shopify.app.*.toml"]) assert.ok(ignore.includes(p), p);
});

test("the privacy webhooks' file header says the app holds no customer data", () => {
  const index = read("src/index.ts");
  assert.match(index, /holds no shop customer data/);
  for (const topic of ["customers/data_request", "customers/redact", "shop/redact"])
    assert.ok(index.includes(topic), topic);
});

test("the theme extension reads the app's metafield first and keeps the manual settings as the fallback", () => {
  const snippet = readFileSync(
    join(
      project,
      "..",
      "academorix-widgets",
      "assets",
      "extensions",
      "academorix-widgets",
      "snippets",
      "academorix-widget.liquid",
    ),
    "utf8",
  );
  assert.ok(snippet.includes("app.metafields.academorix.connection.value"));
  // The metafield wins when it holds both values; otherwise the block's own settings stand.
  const at = (s) => snippet.indexOf(s);
  assert.ok(
    at("assign site = settings.site | strip") < at("app.metafields.academorix.connection.value"),
  );
  assert.ok(at("app.metafields.academorix.connection.value") < at("if site != blank"));
  // The same names the Worker writes.
  const shopify = read("src/core/shopify.ts");
  assert.ok(shopify.includes('namespace: "academorix"') && shopify.includes('key: "connection"'));
});
