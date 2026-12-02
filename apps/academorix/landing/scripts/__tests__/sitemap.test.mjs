/**
 * The sitemap lists only real pages (Search Console coverage, ACA-2874 item 6): every entry resolves
 * to a route the site serves, none is a token page, none redirects. Search Console had 80 sitemap
 * addresses as "Not found (404)", 73 as other 4xx and a long tail as "Page with redirect": a
 * sitemap entry is a promise that the address is a page.
 *
 * `src/app/sitemap.ts` builds its list from the dataset (Sanity) and cannot be imported here (its `@/`
 * imports are bundler aliases), so this file pins three things:
 *   - the rules it applies, `src/functions/marketing/sitemap-rules.function.ts` (token pages, moved pages), which this
 *     file loads directly and checks against `next.config.mjs` both ways;
 *   - that `src/app/sitemap.ts` calls them, and decides a resource hub from its published items;
 *   - the list the English snapshot yields with those rules: every address is a prerendered route
 *     of `route-urls.baseline.txt` and matches no redirect of the config, in each of the 15 languages.
 * It also pins the internal links the 30 Nov crawl found broken: the `/resources` Help Centre band
 * linked `help.academorix.com/<language>` in languages the Help Centre does not serve (404).
 * No browser, no network, no build.
 *
 * Run: `node scripts/run-node-tests.mjs scripts/sitemap.test.mjs`.
 */
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

import "../../../../../packages/academorix/cli/src/core/scripts/structure/ts-resolve.script.mjs";

const WEB = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const requireFromNext = createRequire(join(WEB, "node_modules", "next", "package.json"));
const { match } = requireFromNext("next/dist/compiled/path-to-regexp");

const { LOCALES, localePath } = await import("../../src/functions/i18n/locale.function.ts");
const rules = await import("../../src/functions/marketing/sitemap-rules.function.ts");
const { COLLECTIONS, HELP_CENTRE_LANGUAGES, collectionOfHub, helpCentreLanguage, hubMode } =
  await import("../../src/constants/marketing/content/collections.constant.ts");
const { listedPaths, shelfHubs, pageDocs, libraryPages } = await import("../sitemap-snapshot.mjs");

const config = (await import(pathToFileURL(join(WEB, "next.config.mjs")).href)).default;
const redirects = await config.redirects();
const read = (p) => readFileSync(join(WEB, p), "utf8");
const baseline = new Set(read("scripts/route-urls.baseline.txt").trim().split("\n"));

const LANGUAGE_PREFIX = new RegExp(`^/(${LOCALES.filter((l) => l !== "en").join("|")})(?=/|$)`);
const stripLanguage = (p) => p.replace(LANGUAGE_PREFIX, "") || "/";

/** Redirect rules that move a page: not the host rules, not the `/en` prefix, not the card images. */
const pageRedirects = redirects.filter(
  (r) =>
    !r.has && r.source.startsWith("/") && !r.source.startsWith("/en") && !/image/.test(r.source),
);
const matchers = pageRedirects.map((r) => ({ r, hit: match(r.source) }));

/** The redirects that answer `address`, or []. */
const redirectsOf = (address) =>
  matchers.filter(({ hit }) => hit(address)).map(({ r }) => r.source);

/** Token addresses, one per family, as a visitor meets them. */
const TOKEN_ADDRESSES = [
  "/c/qr-token",
  "/check",
  "/check/ACM-2026-0001",
  "/pay/tok_123",
  "/join/abc123",
  "/s/share-token",
  "/documents/sign/sig_1",
  "/auth/magic",
];

describe("sitemap rules (src/functions/marketing/sitemap-rules.function.ts)", () => {
  it("never lists a token page, in English or in any language prefix", () => {
    for (const address of TOKEN_ADDRESSES)
      for (const l of LOCALES) {
        const url = localePath(address, l);
        assert.equal(rules.isTokenPath(url), true, `${url} is not seen as a token page`);
        assert.equal(rules.isListablePath(url), false, `${url} would be listed`);
      }
  });

  it("names every token family that next.config.mjs sends noindex or no-referrer", () => {
    // `headers()` carries the families; each one must be a TOKEN_ROUTES root.
    const configSource = read("next.config.mjs");
    const block = configSource.slice(
      configSource.indexOf("async headers()"),
      configSource.indexOf("async rewrites()"),
    );
    const families = new Set([
      ...[...block.matchAll(/"(\/[a-z/]+?)(?:\/:[a-z]+)?",?\s*$/gm)].map((m) => m[1]),
      ...[...block.matchAll(/\$\{l\}(\/[a-z/]+?)\/:[a-z]+/g)].map((m) => m[1]),
    ]);
    for (const f of ["/check", "/c", "/join", "/documents/sign", "/auth/magic", "/s", "/pay"])
      assert.ok(families.has(f), `read the token families of the headers: ${f} is missing`);
    for (const f of families)
      assert.ok(
        rules.TOKEN_ROUTES.includes(f),
        `${f} carries a credential (next.config.mjs headers) but is not in TOKEN_ROUTES`,
      );
  });

  it("does not mistake a marketing page for a token page", () => {
    for (const path of ["/", "/sports/football", "/safety", "/security", "/solutions/clubs"])
      for (const l of LOCALES)
        assert.equal(rules.isListablePath(localePath(path, l)), true, `${l} ${path}`);
    // `/s` and `/c` are token roots; `/sports`, `/status`, `/contact` and `/careers` only start with them.
    for (const path of ["/sports", "/status", "/contact", "/careers", "/check-in", "/pricing"])
      assert.equal(rules.isTokenPath(path), false, path);
  });

  it("never lists a team-only page or a route handler", () => {
    for (const path of ["/internal/motion", "/ar/internal/motion", "/api/geo", "/api"])
      assert.equal(rules.isListablePath(path), false, path);
  });

  it("MOVED_PATHS and MOVED_TREES are the redirects of next.config.mjs, no more and no fewer", () => {
    const moved = new Set(rules.MOVED_PATHS);
    const trees = new Set(rules.MOVED_TREES);
    const problems = [];
    // Config to rules: every moved address the config declares is named in the rules.
    for (const r of pageRedirects) {
      const wildcard = r.source.endsWith("/:path*");
      const base = stripLanguage(wildcard ? r.source.slice(0, -"/:path*".length) : r.source);
      if (base.includes(":")) continue; // a pattern that is not a page (the language-card images)
      const named = wildcard ? trees.has(base) : moved.has(base) || trees.has(base);
      if (!named) problems.push(`${r.source} redirects but is not in sitemap-rules.ts`);
    }
    // Rules to config: every name is a redirect of the config (or a route that redirects itself).
    const sources = new Set(
      pageRedirects.map((r) => stripLanguage(r.source.replace(/\/:path\*$/, ""))),
    );
    const SELF = new Map([
      ["/families", ["src/app/[locale]/families/page.tsx", "permanentRedirect"]],
      ["/app", ["src/app/[locale]/app/route.ts", "status: 302"]],
    ]);
    for (const name of [...moved, ...trees]) {
      if (sources.has(name)) continue;
      const self = SELF.get(name);
      if (!self) problems.push(`${name} is in sitemap-rules.ts but nothing redirects it`);
      else if (!read(self[0]).includes(self[1]))
        problems.push(`${name}: ${self[0]} no longer redirects (${self[1]})`);
    }
    assert.deepEqual(problems, []);
  });

  it("every moved address is unlisted in every language, and so is everything below a moved tree", () => {
    const addresses = [
      ...rules.MOVED_PATHS,
      ...rules.MOVED_TREES,
      ...rules.MOVED_TREES.map((t) => `${t}/some-entry`),
    ];
    for (const a of addresses)
      for (const l of LOCALES)
        assert.equal(
          rules.isListablePath(localePath(a, l)),
          false,
          `${localePath(a, l)} is listed`,
        );
  });
});

describe("what the dataset cannot put back", () => {
  it("a dataset that still holds the pages production listed as redirects lists none of them", () => {
    // Observed in the production sitemap on 30 Nov 2026 (crawl: reports/aca2874-w6/crawl.tsv, 105
    // entries answering 308): pages withdrawn or moved in the code, still documents in the Sanity
    // dataset (it is not re-seeded).
    const STALE = [
      "/features",
      "/resources/case-studies",
      "/resources/webinars",
      "/resources/help",
      "/resources/help/set-up-your-academy",
    ];
    for (const path of STALE)
      for (const l of LOCALES) assert.equal(rules.isListablePath(localePath(path, l)), false, path);
  });

  it("a resource hub below six published items is a shelf, not a page, whatever its document says", () => {
    // `hubMode` is the rule the route redirects by; the sitemap reads the same one.
    for (const hub of ["blog", "guides", "templates"]) {
      const collection = collectionOfHub(hub);
      assert.ok(collection, hub);
      assert.equal(hubMode(collection, 3), "shelf");
      assert.equal(hubMode(collection, 6), "index");
    }
    assert.ok(shelfHubs.has("/resources/blog"), "the snapshot's blog hub is a shelf");
    for (const hub of shelfHubs) assert.equal(listedPaths.includes(hub), false, `${hub} is listed`);
  });

  it("app/sitemap.ts applies these rules to every document, in every language, and to the library", () => {
    const src = read("src/app/sitemap.ts");
    assert.match(src, /from "@\/src\/functions\/marketing\/sitemap-rules\.function"/);
    assert.match(
      src,
      /isHiddenPath\(path, hidden\) \|\| !isListablePath\(path\) \|\| shelves\.has\(path\)/,
    );
    assert.match(src, /if \(!isListablePath\(libraryPath\(d\)\)\) continue;/);
    // The shelf decision reads the published items, with the route's own rule.
    assert.match(src, /hubMode\(collection, itemsOf\(collection, docs\)\.length\) !== "index"/);
    // One place builds the entries: nothing is added after the filter.
    assert.equal(
      [...src.matchAll(/entries\.set\(/g)].length,
      1,
      "entries are added in more than one place",
    );
  });
});

describe("the list the snapshot yields", () => {
  it("is large enough to mean something, with the pages the audit named", () => {
    assert.ok(listedPaths.length > 100, `only ${listedPaths.length} listed paths`);
    for (const p of ["/", "/pricing", "/product/schedule", "/sports/football", "/about/facts"])
      assert.ok(listedPaths.includes(p), `${p} is not listed`);
  });

  it("lists no address twice", () => {
    const seen = new Set();
    const twice = listedPaths.filter((p) => (seen.has(p) ? true : (seen.add(p), false)));
    assert.deepEqual(twice, []);
  });

  it("lists no token page and no team-only page", () => {
    assert.deepEqual(
      listedPaths.filter((p) => rules.isTokenPath(p) || rules.isPrivatePath(p)),
      [],
    );
  });

  it("lists no address that redirects, in any of the 15 languages", () => {
    const hits = [];
    for (const path of listedPaths)
      for (const l of LOCALES) {
        const url = localePath(path, l);
        const by = redirectsOf(url);
        if (by.length) hits.push(`${url} is redirected by ${by.join(", ")}`);
      }
    assert.deepEqual(hits, []);
  });

  it("lists only routes the site serves: every English address is prerendered (route-urls.baseline.txt)", () => {
    const missing = listedPaths.filter((p) => !baseline.has(p));
    assert.deepEqual(missing, []);
  });

  it("lists no page of a route that does not exist in code (no route file, no route handler)", () => {
    // A page is a `page.tsx` under app/[locale], a segment of the path matched by a folder of the
    // same name first, else by a dynamic folder (`[slug]`, `[entry]`).
    const exists = (dir, parts) => {
      if (parts.length === 0) return existsSync(join(dir, "page.tsx"));
      const [head, ...rest] = parts;
      const exact = join(dir, head);
      if (existsSync(exact) && exists(exact, rest)) return true;
      return readdirSync(dir, { withFileTypes: true })
        .filter((e) => e.isDirectory() && /^\[[a-z]+\]$/.test(e.name))
        .some((e) => exists(join(dir, e.name), rest));
    };
    const pageExists = (p) =>
      exists(join(WEB, "src", "app", "[locale]"), p.split("/").filter(Boolean));
    const missing = listedPaths.filter((p) => !pageExists(p));
    assert.deepEqual(missing, []);
  });

  it("lists every resource article, playbook and template that has a page, none that does not", () => {
    assert.ok(libraryPages.length >= 10, `${libraryPages.length} library pages in the snapshot`);
    for (const { path } of libraryPages)
      assert.ok(listedPaths.includes(path), `${path} is not listed`);
    for (const def of Object.values(COLLECTIONS).filter((d) => !d.detail))
      assert.equal(
        listedPaths.some((p) => p.startsWith(`/resources/${def.hub}/`)),
        false,
        `${def.hub} has no pages of its own`,
      );
  });

  it("lists nothing the content marks noindex", () => {
    const noindex = new Set(pageDocs.filter(({ doc }) => doc.seo?.noIndex).map(({ path }) => path));
    assert.deepEqual(
      listedPaths.filter((p) => noindex.has(p)),
      [],
    );
  });
});

describe("internal links to the Help Centre", () => {
  const DOCS = resolve(WEB, "..", "docs");

  it("names the Help Centre's own languages (apps/academorix/docs/src/functions/i18n.function.ts)", () => {
    const i18n = readFileSync(join(DOCS, "src", "functions", "i18n.function.ts"), "utf8");
    const m = i18n.match(/languages:\s*\[([^\]]*)\]/);
    assert.ok(m, "apps/academorix/docs/src/functions/i18n.function.ts declares its languages");
    const docsLanguages = [...m[1].matchAll(/"([a-z-]+)"/g)].map((x) => x[1]);
    assert.deepEqual([...HELP_CENTRE_LANGUAGES], docsLanguages);
  });

  it("sends every site language to a language the Help Centre serves, English for the rest", () => {
    for (const l of LOCALES) {
      const lang = helpCentreLanguage(l);
      assert.ok(HELP_CENTRE_LANGUAGES.includes(lang), `${l} goes to ${lang}`);
      assert.equal(lang, HELP_CENTRE_LANGUAGES.includes(l) ? l : "en", l);
    }
    // The 30 Nov crawl: these opened help.academorix.com/<language>/... and answered 404.
    for (const l of ["hi", "ur", "bn", "ml", "fil", "fa", "zh-hans"])
      assert.equal(helpCentreLanguage(l), "en", l);
  });

  it("the /resources band and the help hub build their links with that rule, never the raw site language", () => {
    const data = read("src/components/land/sections/library/data.ts");
    assert.match(data, /\$\{HELP_CENTRE_URL\}\/\$\{helpCentreLanguage\(locale\)\}\$\{path\}/);
    const hubState = read("src/components/land/sections/library/hub-state.ts");
    assert.match(hubState, /\$\{hubHref\("help", 0\)\}\/\$\{helpCentreLanguage\(locale\)\}/);
    for (const [file, src] of [
      ["data.ts", data],
      ["hub-state.ts", hubState],
    ])
      assert.equal(/\}\/\$\{locale\}/.test(src), false, `${file} puts the site language in a URL`);
  });

  it("every article the band starts with, and its search, is a page of the Help Centre", () => {
    const resources = pageDocs.find(({ path }) => path === "/resources");
    assert.ok(resources, "/resources is a document of the snapshot");
    const band = (resources.doc.sections ?? []).find((s) => s._type === "libraryHelp");
    assert.ok(band, "/resources carries the Help Centre band");
    assert.ok(band.items.length > 0, "the band lists articles");
    for (const item of band.items)
      assert.ok(
        existsSync(join(DOCS, "src", "content", "docs", `${item.path}.mdx`)),
        `${item.path} is not an article of the Help Centre`,
      );
    assert.ok(
      existsSync(join(DOCS, "src", "app", "[lang]", "search")),
      "the Help Centre has a search page",
    );
    for (const l of band.languages)
      assert.ok(
        HELP_CENTRE_LANGUAGES.includes(l.locale),
        `${l.locale} is not a Help Centre language`,
      );
  });
});
