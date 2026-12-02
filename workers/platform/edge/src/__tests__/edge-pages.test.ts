// ACA-3025: the edge's own pages draw their words from @academorix/i18n and their look from the brand
// package (ui.md "Full-page states always carry a brand illustration"). The fifteen languages of the
// catalogue, the bundle holding only the edge's keys, no colour literal in the edge's sources, the
// right-to-left pages (ar, ur, fa), the one shared language pick, and the generated module being the
// current one (the box gate runs `node scripts/gen-edge-pages.mjs --check` the same way).
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import {
  EDGE_ART,
  EDGE_RTL,
  EDGE_STATE_ART,
  EDGE_TOKENS_CSS,
  EDGE_WORDS,
  type EdgeKey,
  type EdgeLang,
} from "../functions/edge-pages.generated.ts";
import { EDGE_LANGS, edgeDir, edgeLang, word } from "../functions/language.function.ts";
import { STATUS_URL } from "../functions/outage.ts";
import { notFoundHtml, outageHtml } from "../functions/state-page.function.ts";

const edgeDirPath = join(import.meta.dirname, "..", "..");
const repo = join(edgeDirPath, "..", "..", "..");
const catalogue = (lang: string): Record<string, string> =>
  JSON.parse(
    readFileSync(
      join(repo, "packages", "figentra", "i18n", "assets", "lang", `${lang}.json`),
      "utf8",
    ),
  );
const PREFIX = "edge.page.";
const esc = (s: string): string => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const EXPECTED_KEYS: readonly EdgeKey[] = [
  "edge.page.notFound.body",
  "edge.page.notFound.link",
  "edge.page.notFound.title",
  "edge.page.outage.body",
  "edge.page.outage.retry",
  "edge.page.outage.title",
];

test("the bundle is the current generated module (words, tokens, drawings)", () => {
  // Throws (non-zero exit) when src/functions/edge-pages.generated.ts is stale against the catalogue and the brand package.
  execFileSync(
    process.execPath,
    ["--no-warnings", join(edgeDirPath, "scripts", "gen-edge-pages.mjs"), "--check"],
    {
      stdio: "pipe",
    },
  );
});

test("every edge key exists in all fifteen languages of the catalogue, or shows English by the shared rule", () => {
  assert.equal(EDGE_LANGS.length, 15);
  const en = EDGE_WORDS.en;
  assert.deepEqual(Object.keys(en).sort(), [...EXPECTED_KEYS].sort());
  for (const lang of EDGE_LANGS) {
    const cat = catalogue(lang);
    for (const key of EXPECTED_KEYS) {
      assert.equal(typeof cat[key], "string", `${lang}.json lacks ${key}`);
      assert.ok(cat[key]!.length > 0, `${lang}.json has an empty ${key}`);
      assert.equal(
        EDGE_WORDS[lang][key],
        cat[key],
        `the bundle's ${lang} ${key} is the catalogue's`,
      );
      assert.equal(word(lang, key), cat[key]);
    }
  }
  // The fallback rule: a language that lacks a key shows the English word, never the bare key.
  const de = EDGE_WORDS.de as Partial<Record<EdgeKey, string>>;
  const kept = de["edge.page.notFound.link"];
  delete de["edge.page.notFound.link"];
  try {
    assert.equal(word("de", "edge.page.notFound.link"), en["edge.page.notFound.link"]);
  } finally {
    de["edge.page.notFound.link"] = kept;
  }
});

test("the bundle holds no key outside the edge set", () => {
  for (const lang of EDGE_LANGS)
    for (const key of Object.keys(EDGE_WORDS[lang]))
      assert.ok(key.startsWith(PREFIX), `${lang}: ${key} is not an edge key`);
  const generated = readFileSync(
    join(edgeDirPath, "src", "functions", "edge-pages.generated.ts"),
    "utf8",
  );
  // A catalogue key from another surface (the console's own outage page) must not ride along.
  assert.equal(generated.includes('"console.outage.title"'), false);
  assert.ok(generated.length < 40_000, `the bundle is ${generated.length} bytes (budget 40000)`);
});

test("the fifteen languages are the catalogue's; the right-to-left ones are ar, ur and fa", () => {
  const cfg = JSON.parse(
    readFileSync(join(repo, "packages", "figentra", "i18n", "check.config.json"), "utf8"),
  ) as { source: string; targets: string[]; partialTargets: string[] };
  const names = [cfg.source, ...cfg.targets, ...cfg.partialTargets].map((p) =>
    p.replace(/^assets\/lang\//, "").replace(/\.json$/, ""),
  );
  assert.deepEqual([...EDGE_LANGS], names);
  assert.deepEqual([...EDGE_RTL].sort(), ["ar", "fa", "ur"]);
});

/** Every .ts and .mjs source of the edge that is written by hand (not the generated module, not the tests). */
function handWritten(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) {
      if (name !== "node_modules" && name !== "__tests__" && name !== ".wrangler")
        out.push(...handWritten(p));
    } else if (/\.(ts|mjs)$/.test(name) && !name.endsWith(".generated.ts")) out.push(p);
  }
  return out;
}

test("no hex, oklch, rgb or hsl colour literal in the edge's hand-written sources (tokens only, ui.md section 4)", () => {
  const files = handWritten(edgeDirPath);
  assert.ok(files.length > 5);
  const colour = /(?<![\w&])#[0-9a-fA-F]{3,8}\b|\b(?:oklch|oklab|rgba?|hsla?|lab|lch)\(/;
  for (const file of files) {
    const text = readFileSync(file, "utf8");
    assert.equal(colour.test(text), false, `${file} writes a colour literal; use a brand token`);
  }
  // The look itself is the brand's: the generated CSS carries the tokens (and only there).
  assert.match(EDGE_TOKENS_CSS, /--accent:var\(--volt\)/);
  assert.match(EDGE_TOKENS_CSS, /prefers-color-scheme:dark/);
  assert.match(EDGE_TOKENS_CSS, /--illustration-primary:/);
});

test("no web-font fetch and no script: the page carries system fallbacks only", () => {
  for (const lang of EDGE_LANGS) {
    const html = notFoundHtml(lang);
    assert.equal(/@font-face|@import|<script|<link|url\(/i.test(html), false, lang);
    assert.match(html, /--font-sans:[^;]*sans-serif/);
  }
});

test("each page is in its language, with the drawing, and right to left for ar, ur and fa", () => {
  for (const lang of EDGE_LANGS) {
    const dir = edgeDir(lang);
    assert.equal(dir, EDGE_RTL.includes(lang) ? "rtl" : "ltr");
    const nf = notFoundHtml(lang);
    const out = outageHtml({ lang, retryHref: "/x?y=1", status: STATUS_URL });
    for (const html of [nf, out]) {
      assert.ok(html.startsWith(`<!doctype html><html lang="${lang}" dir="${dir}">`), lang);
      assert.ok(html.includes(EDGE_ART.error[dir]), `${lang}: the ${dir} drawing`);
      assert.ok(html.includes('class="art" aria-hidden="true"'), "decorative drawing");
      assert.equal(/edge\.page\./.test(html), false, `${lang}: a bare key was drawn`);
    }
    assert.ok(nf.includes(`<h1>${esc(EDGE_WORDS[lang]["edge.page.notFound.title"]!)}</h1>`), lang);
    assert.ok(out.includes(`<h1>${esc(EDGE_WORDS[lang]["edge.page.outage.title"]!)}</h1>`), lang);
    assert.ok(out.includes(`href="/x?y=1">`), lang);
    assert.ok(
      out.includes(
        'class="quiet" href="https://status.academorix.com" dir="ltr" lang="en">status.academorix.com</a>',
      ),
    );
  }
  // The right-to-left snapshot: the mirrored drawing, logical sides only, the Arabic-script stack.
  for (const lang of ["ar", "ur", "fa"] as const) {
    const html = notFoundHtml(lang);
    assert.ok(html.includes(`<html lang="${lang}" dir="rtl">`));
    assert.ok(html.includes(EDGE_ART.error.rtl));
    assert.equal(html.includes(EDGE_ART.error.ltr), false);
    assert.match(html, /html\[dir=rtl\] body\{font-family:var\(--font-arabic\)\}/);
    assert.match(html, /text-align:start/);
    assert.equal(
      /(?:margin|padding|border)-(?:left|right)|text-align:(?:left|right)|\bleft:|\bright:/.test(
        html.split("<style>")[1]!.split("</style>")[0]!,
      ),
      false,
    );
  }
  assert.ok(notFoundHtml("en").includes(EDGE_ART.error.ltr));
  assert.equal(EDGE_STATE_ART.notFound, "error");
  assert.equal(EDGE_STATE_ART.outage, "error");
});

test("the language pick is one helper: the first supported of the fifteen, by weight then order", () => {
  const cases: Array<[string | null, EdgeLang]> = [
    [null, "en"],
    ["", "en"],
    ["sw-KE", "en"],
    ["AR", "ar"],
    ["ar-AE,ar;q=0.9", "ar"],
    ["ur-PK,ur;q=0.9,en;q=0.5", "ur"],
    ["fa-IR", "fa"],
    ["sw, fr;q=0.5", "fr"],
    ["en;q=0.4, de;q=0.9", "de"],
    ["xx;q=0, tr", "tr"],
    ["de;q=0, fr", "fr"],
    ["zh-CN,zh;q=0.9", "zh-Hans"],
    ["zh-TW,fr", "fr"],
    ["zh-Hant", "en"],
    ["pt-PT", "pt-BR"],
    ["tl", "fil"],
    ["fil-PH", "fil"],
    ["hi-IN", "hi"],
    ["ml", "ml"],
    ["bn-BD", "bn"],
    ["ru-RU,ru;q=0.9", "ru"],
    ["es-419", "es"],
  ];
  for (const [header, want] of cases) assert.equal(edgeLang(header), want, String(header));
});
