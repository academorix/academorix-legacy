/*
 * The Shopify theme app extension: every app block's schema, the fifteen locale sets, the loader
 * script, and the rules that keep the extension a pure publishable-key embed (no secret, no external
 * address but the academy's own loader origin placeholder, no scope).
 *
 *   node --test __tests__/    (from packages/shared/integrations/shopify/academorix-widgets, no install needed)
 */
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

import { LANGUAGES, WIDGETS, files } from "../scripts/generate-blocks.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const project = join(here, "..");
const ext = join(project, "assets", "extensions", "academorix-widgets");
const repo = join(project, "..", "..", "..");
const read = (p) => readFileSync(p, "utf8");

/** Every file under `dir`, relative to it. */
function walk(dir, base = dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? walk(join(dir, e.name), base) : [relative(base, join(dir, e.name))],
  );
}

/** The one address a file may name: the placeholder the block's text field shows. */
const ALLOWED_URLS = new Set(["https://your-academy.sites.academorix.com"]);

/** Words that are the same in English and in that language (loanwords, cognates). */
const SAME = new Set([
  "fr names.programmes",
  "fr look.compact",
  "es look.compact",
  "fil look.card",
  "fil look.plain",
  "fil look.compact",
  "fil lang.label",
  "de look.card",
]);

const schemaOf = (text) => {
  const m = /\{%-?\s*schema\s*-?%\}([\s\S]*?)\{%-?\s*endschema\s*-?%\}/.exec(text);
  assert.ok(m, "a schema");
  return JSON.parse(m[1]);
};

/** `{ a: { b: "x" } }` to `{ "a.b": "x" }`. */
function flatten(obj, prefix = "") {
  const out = {};
  for (const [k, v] of Object.entries(obj)) {
    const key = prefix ? `${prefix}.${k}` : k;
    if (v && typeof v === "object") Object.assign(out, flatten(v, key));
    else out[key] = v;
  }
  return out;
}

// Shopify names the Simplified Chinese locale zh-CN; the platform calls it zh-Hans.
const SHOPIFY_CODE = { "zh-Hans": "zh-CN" };
const localeFile = (code, kind) =>
  join(
    ext,
    "locales",
    `${code === "en" ? "en.default" : (SHOPIFY_CODE[code] ?? code)}${kind}.json`,
  );

const blockFiles = readdirSync(join(ext, "blocks")).filter((f) => f.endsWith(".liquid"));

test("the blocks are exactly what the generator table makes", () => {
  const want = files();
  assert.deepEqual(blockFiles.map((f) => `blocks/${f}`).sort(), [...want.keys()].sort());
  for (const [path, text] of want) assert.equal(read(join(ext, path)), text, path);
});

test("one block per widget kind, the same list as the platform and the WordPress plugin", () => {
  const domain = read(join(repo, "packages/academorix/domain/src/core/site/site-widget-keys.ts"));
  const kinds = /SAVED_WIDGET_KINDS[^=]*=\s*\[([^\]]*)\]/.exec(domain)?.[1].match(/"([a-z-]+)"/g);
  assert.ok(kinds?.length, "the domain's widget list");
  const sites = read(join(repo, "apps/sites/renderer/src/functions/embed.function.ts"));
  const embed = /EMBED_WIDGETS = \[([^\]]*)\]/.exec(sites)?.[1].match(/"([a-z-]+)"/g);
  assert.deepEqual([...(embed ?? [])].sort(), [...kinds].sort());
  assert.deepEqual(
    WIDGETS.map(([w]) => `"${w}"`).sort(),
    [...kinds].sort(),
    "every widget kind has a block",
  );
  // The loader knows the same elements.
  const loader = read(join(repo, "apps/sites/renderer/public/embed/v1/loader.js"));
  for (const [w] of WIDGETS) assert.ok(loader.includes(`"${w}"`), `loader knows ${w}`);
  // Eight blocks and the open-day banner (an app embed).
  assert.equal(blockFiles.length, WIDGETS.length + 1);
});

test("every block's schema: name, target, settings with unique ids, the loader's own words", () => {
  const en = flatten(JSON.parse(read(localeFile("en", ".schema"))));
  for (const f of blockFiles) {
    const s = schemaOf(read(join(ext, "blocks", f)));
    assert.ok(s.name.startsWith("t:"), `${f}: the name is translated`);
    assert.ok(["section", "body"].includes(s.target), `${f}: target`);
    assert.equal(s.javascript, "academorix-widgets.js");
    assert.equal(s.stylesheet, "academorix-widgets.css");
    const ids = s.settings.filter((x) => x.id).map((x) => x.id);
    assert.equal(new Set(ids).size, ids.length, `${f}: setting ids are unique`);
    for (const id of ["site", "key", "look", "theme", "mode", "lang", "min_height"])
      assert.ok(ids.includes(id), `${f}: has ${id}`);
    // The help text of the two connection fields exists and the key field says what it is.
    const key = s.settings.find((x) => x.id === "key");
    assert.equal(key.info, "t:key.info");
    assert.match(en["key.info"], /pk_live_/);
    assert.match(en["key.info"], /Never paste a secret/);
    // Range: Shopify allows at most 101 steps.
    const range = s.settings.find((x) => x.type === "range");
    assert.ok((range.max - range.min) / range.step <= 100);
    assert.ok(range.default >= range.min && range.default <= range.max);
    // The language list is auto + the platform's fifteen, values the loader accepts.
    const lang = s.settings.find((x) => x.id === "lang");
    assert.deepEqual(
      lang.options.map((o) => o.value),
      ["auto", ...LANGUAGES.map(([c]) => c)],
    );
    assert.equal(lang.default, "auto");
    // Select defaults are one of their options.
    for (const sel of s.settings.filter((x) => x.type === "select"))
      assert.ok(
        sel.options.some((o) => o.value === sel.default),
        `${f}: ${sel.id} default`,
      );
    // No secret-looking setting: a secret would be a password-like field, and there is none.
    for (const x of s.settings) assert.ok(!/secret|token|password|private/i.test(x.id ?? ""), x.id);
  }
});

test("block names fit Shopify's 25 characters in every language", () => {
  for (const [code] of LANGUAGES) {
    const flat = flatten(JSON.parse(read(localeFile(code, ".schema"))));
    for (const k of Object.keys(flat).filter((x) => x.startsWith("names.")))
      assert.ok([...flat[k]].length <= 25, `${code} ${k}: ${flat[k]} is ${[...flat[k]].length}`);
  }
});

test("the fifteen languages: every t: key exists in every locale file, and no file has more", () => {
  assert.equal(LANGUAGES.length, 15);
  const used = new Set();
  for (const f of blockFiles)
    JSON.stringify(schemaOf(read(join(ext, "blocks", f)))).replace(/"t:([\w.]+)"/g, (_, k) => {
      used.add(k);
      return "";
    });
  const snippet = read(join(ext, "snippets", "academorix-widget.liquid"));
  const spoken = new Set([...snippet.matchAll(/'([\w.]+)'\s*\|\s*t\b/g)].map((m) => m[1]));
  assert.ok(spoken.size >= 10);
  const en = {
    ".schema": flatten(JSON.parse(read(localeFile("en", ".schema")))),
    "": flatten(JSON.parse(read(localeFile("en", "")))),
  };
  assert.deepEqual([...used].sort(), Object.keys(en[".schema"]).sort(), "schema keys are all used");
  assert.deepEqual([...spoken].sort(), Object.keys(en[""]).sort(), "storefront keys are all used");
  assert.ok(used.size + spoken.size >= 40 && used.size + spoken.size <= 60, "about fifty strings");

  const placeholders = (s) => (s.match(/\{\{[^}]*\}\}|%\{[^}]*\}/g) ?? []).sort().join();
  for (const [code] of LANGUAGES) {
    for (const kind of [".schema", ""]) {
      const flat = flatten(JSON.parse(read(localeFile(code, kind))));
      assert.deepEqual(Object.keys(flat).sort(), Object.keys(en[kind]).sort(), `${code}${kind}`);
      for (const [k, v] of Object.entries(flat)) {
        assert.equal(typeof v, "string");
        assert.ok(v.trim() && !/[—–]/.test(v), `${code} ${k}: empty or a dash`);
        assert.ok(!/!/.test(v), `${code} ${k}: no exclamation marks`);
        assert.equal(placeholders(v), placeholders(en[kind][k]), `${code} ${k}: placeholders`);
        // Things that must stay as written in every language.
        if (/pk_live_/.test(en[kind][k])) assert.ok(v.includes("pk_live_"), `${code} ${k}`);
        if (/pk_test_/.test(en[kind][k])) assert.ok(v.includes("pk_test_"), `${code} ${k}`);
        if (/https:\/\//.test(en[kind][k])) assert.ok(v.includes("https://"), `${code} ${k}`);
        if (/Academorix/.test(en[kind][k])) assert.ok(v.includes("Academorix"), `${code} ${k}`);
        if (/\bBeta\b/.test(en[kind][k])) assert.ok(/\bBeta/.test(v), `${code} ${k}: Beta noted`);
        // A translation is not the English left in place (the widget kind names and "Card" excepted).
        if (code !== "en" && /[a-z]{4}/.test(en[kind][k]) && !SAME.has(`${code} ${k}`))
          assert.notEqual(v, en[kind][k], `${code} ${k}: still English`);
      }
    }
  }
  // Right to left languages are written in their own script.
  for (const code of ["ar", "ur", "fa"]) {
    const flat = flatten(JSON.parse(read(localeFile(code, ".schema"))));
    assert.match(flat["site.label"], /[؀-ۿ]/);
  }
  // The files on disk are exactly the fifteen sets: no stray locale.
  const onDisk = readdirSync(join(ext, "locales")).sort();
  const want = LANGUAGES.flatMap(([c]) => [
    `${c === "en" ? "en.default" : (SHOPIFY_CODE[c] ?? c)}.json`,
    `${c === "en" ? "en.default" : (SHOPIFY_CODE[c] ?? c)}.schema.json`,
  ]).sort();
  assert.deepEqual(onDisk, want);
});

test("the Beta languages are noted wherever the language is chosen", () => {
  for (const [code] of LANGUAGES) {
    const flat = flatten(JSON.parse(read(localeFile(code, ".schema"))));
    assert.match(flat["lang.info"], /Beta/, code);
  }
  assert.match(read(join(project, "README.md")), /Beta/);
});

test("no secret, no external address, no scope, no inline script", () => {
  const secret =
    /(sk_(live|test)_|shpat_|shpss_|shpca_|shppa_|api[_-]?secret|client_secret|-----BEGIN|AKIA[0-9A-Z]{12})/i;
  // A whole publishable key (public, but a real one would still be a copied value): placeholders only.
  const wholeKey = /pk_(live|test)_[a-z]{2}\d_[A-Za-z0-9_-]{32}/;
  const scanned = [
    ...walk(ext).map((p) => join(ext, p)),
    join(project, "package.json"),
    join(project, "README.md"),
  ];
  for (const abs of scanned) {
    const text = read(abs);
    const name = relative(project, abs);
    assert.ok(!secret.test(text), `${name}: a secret-looking value`);
    assert.ok(!wholeKey.test(text), `${name}: a whole key`);
  }
  // External addresses: none in the extension but the loader origin placeholder.
  for (const p of walk(ext)) {
    const text = read(join(ext, p));
    for (const [url] of text.matchAll(/https?:\/\/[^\s"'<>)]+/g)) {
      const bare = url.replace(/[.,;]+$/, "");
      if (bare === "https://") continue; // the scheme a help text talks about
      assert.ok(ALLOWED_URLS.has(bare), `${p}: external address ${bare}`);
    }
    if (p.endsWith(".liquid")) {
      assert.ok(
        !/<script[\s>]/i.test(text.replace(/\{%-?\s*comment[\s\S]*?endcomment\s*-?%\}/g, "")),
        `${p}: inline script`,
      );
      assert.ok(!/<(link|img|iframe)\b/i.test(text), `${p}: loads something itself`);
    }
  }
  // One app configuration only (SI9): this folder has none, because a deploy from here would
  // overwrite the real one. The app's own file lists this extension, asks for no scopes and holds
  // no client id in the repo.
  assert.ok(!existsSync(join(project, "shopify.app.toml")), "no app config in the widgets folder");
  const app = read(join(project, "..", "academorix-app", "shopify.app.toml"));
  assert.match(
    app,
    /extension_directories\s*=\s*\["\.\.\/academorix-widgets\/assets\/extensions\/\*"\]/,
  );
  assert.match(app, /\[access_scopes\]\s*\nscopes\s*=\s*""/);
  assert.match(app, /client_id\s*=\s*"REPLACE_WITH_CLIENT_ID_FROM_app_config_link"/);
  assert.ok(!/client_secret/i.test(app));
  assert.match(read(join(ext, "shopify.extension.toml")), /type\s*=\s*"theme"/);
  // The theme sends the loader address only from the block's own setting, over https.
  const snippet = read(join(ext, "snippets", "academorix-widget.liquid"));
  assert.match(snippet, /parts\[0\] == 'https:'/);
  assert.ok(snippet.includes("| escape"), "outputs are escaped");
  assert.ok(!/\{\{[^}|]*settings\.[a-z_]+\s*\}\}/.test(snippet), "no raw setting is printed");
});

test("the loader script: one loader, only from a well-formed https site and key", () => {
  const src = read(join(ext, "assets", "academorix-widgets.js"));
  const run = (wrappers, existing = false) => {
    const added = [];
    const listeners = {};
    const doc = {
      readyState: "complete",
      head: { appendChild: (n) => added.push(n) },
      documentElement: { appendChild: (n) => added.push(n) },
      addEventListener: (t, fn) => (listeners[t] = fn),
      querySelector: (sel) => (existing && sel.includes("data-academorix-loader") ? {} : null),
      querySelectorAll: () => wrappers.map((a) => ({ getAttribute: (n) => a[n] ?? null })),
      createElement: () => {
        const attrs = {};
        return { setAttribute: (k, v) => (attrs[k] = v), attrs };
      },
    };
    vm.runInNewContext(src, { document: doc });
    return { added, listeners };
  };
  const KEY = "pk_live_ae1_" + "A".repeat(32);
  const ok = { "data-site": "https://elite.sites.academorix.com", "data-key": KEY };

  const a = run([ok, ok]);
  assert.equal(a.added.length, 1, "one loader for many blocks");
  assert.equal(a.added[0].src, "https://elite.sites.academorix.com/embed/v1/loader.js");
  assert.equal(a.added[0].attrs["data-key"], KEY);
  assert.equal(a.added[0].async, true);
  assert.ok("shopify:section:load" in a.listeners, "the theme editor adds blocks without a reload");

  assert.equal(run([ok], true).added.length, 0, "never a second loader");
  assert.equal(run([{ ...ok, "data-site": "http://elite.example" }]).added.length, 0, "http");
  assert.equal(run([{ ...ok, "data-site": "https://elite.example/path" }]).added.length, 0, "path");
  assert.equal(run([{ ...ok, "data-site": "https://evil.example@x.com" }]).added.length, 0, "user");
  assert.equal(run([{ ...ok, "data-site": "javascript:alert(1)" }]).added.length, 0, "scheme");
  assert.equal(run([{ ...ok, "data-key": "sk_live_whatever" }]).added.length, 0, "not a pk key");
  assert.equal(run([{ ...ok, "data-key": KEY + "x" }]).added.length, 0, "wrong length");
  // The first well-formed pair wins when an earlier block is half filled in.
  const b = run([{ "data-site": "", "data-key": "" }, ok]);
  assert.equal(b.added.length, 1);
  // It touches nothing of the visitor.
  const code = src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
  assert.ok(!/cookie|localStorage|sessionStorage|fetch\(|XMLHttpRequest|sendBeacon/i.test(code));
});

test("the key pattern here is the platform's", () => {
  const domain = read(join(repo, "packages/academorix/domain/src/core/site/site-widget-keys.ts"));
  assert.ok(domain.includes(String.raw`/^pk_(live|test)_([a-z]{2}\d)_([A-Za-z0-9_-]{32})$/`));
  assert.ok(
    read(join(ext, "assets", "academorix-widgets.js")).includes(
      String.raw`/^pk_(live|test)_[a-z]{2}\d_[A-Za-z0-9_-]{32}$/`,
    ),
  );
  // 12 characters of prefix + 32 = the 44 the Liquid check counts.
  assert.ok(read(join(ext, "snippets", "academorix-widget.liquid")).includes("key_size == 44"));
});
