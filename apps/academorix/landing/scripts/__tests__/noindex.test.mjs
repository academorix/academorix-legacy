/**
 * Which pages are `noindex` (Search Console coverage, ACA-2874 item 6): marketing pages never are,
 * token pages always are. Search Console had 180 addresses as "Excluded by noindex"; the audit asks
 * that the token pages (an invite, a pay link, a share link, a document to sign, a sign-in link, a
 * certificate number) stay `noindex` and out of the sitemap, and that no marketing page is `noindex`.
 *
 * Three places can say `noindex`, and each is pinned here:
 *   - the response header (`X-Robots-Tag`, `next.config.mjs` `headers()`), tested with the matcher
 *     Next itself uses, over every language prefix;
 *   - the page's metadata (`robots`), read from the route's source, because a route's
 *     `generateMetadata` cannot be run without the bundler;
 *   - the content document's `seo.noIndex`, read from the English snapshot.
 * Every place in the code that writes `index: false` or `noIndex: true` is on an allow list with its
 * reason, so a new one fails here instead of silently taking a page out of search.
 * No browser, no network, no build.
 *
 * Run: `node scripts/run-node-tests.mjs scripts/noindex.test.mjs`.
 */
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

import "../../../../../packages/academorix/cli/src/core/scripts/structure/ts-resolve.script.mjs";

const WEB = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const requireFromNext = createRequire(join(WEB, "node_modules", "next", "package.json"));
const { match } = requireFromNext("next/dist/compiled/path-to-regexp");

const { LOCALES, localePath } = await import("../../src/functions/i18n/locale.function.ts");
const { docIndexing } = await import("../../src/functions/marketing/indexing.function.ts");
const { TOKEN_ROUTES, isTokenPath } =
  await import("../../src/functions/marketing/sitemap-rules.function.ts");
const { listedPaths, pageDocs, shelfHubs } = await import("../sitemap-snapshot.mjs");

const config = (await import(pathToFileURL(join(WEB, "next.config.mjs")).href)).default;
const rules = await config.headers();
const read = (p) => readFileSync(join(WEB, p), "utf8");

/** The header value an address receives for a key, or undefined when no rule matches it. */
const headerFor = (address, key) => {
  for (const rule of rules) {
    if (!match(rule.source)(address)) continue;
    const h = rule.headers.find((x) => x.key.toLowerCase() === key.toLowerCase());
    if (h) return h.value;
  }
  return undefined;
};

/** One address of each token family, as a visitor meets it, and the route that renders it. */
const TOKEN_PAGES = [
  { address: "/c/qr-token", source: "src/components/land/routes/certificate-route.tsx" },
  { address: "/check", source: "src/components/land/routes/certificate-route.tsx" },
  { address: "/check/ACM-2026-0001", source: "src/components/land/routes/certificate-route.tsx" },
  { address: "/pay/tok_123", source: "src/components/pay/pay-route.tsx" },
  { address: "/join/abc123", source: "src/components/join/join-route.tsx" },
  { address: "/documents/sign/sig_1", source: "src/components/join/join-route.tsx" },
  { address: "/s/share-token", source: "src/components/share/share-route.tsx" },
  { address: "/auth/magic", source: "src/components/auth/magic-link-route.tsx" },
  // ACA-2952 u5: the live score link (the token in the fragment; an older path link redirects once).
  {
    address: "/live",
    source: "src/components/scoreboard/scoreboard-route/scoreboard-route.tsx",
  },
  {
    address: "/live/tok_123",
    source: "src/components/scoreboard/scoreboard-route/scoreboard-route.tsx",
  },
];

/** How a source file says noindex in metadata. */
const SAYS_NOINDEX = /robots:\s*\{\s*index:\s*false|noIndex:\s*true/;

describe("token pages are noindex", () => {
  it("every token family has a rule, and the rules cover the families of the sitemap rules", () => {
    for (const root of TOKEN_ROUTES) {
      const covered = TOKEN_PAGES.some(
        (p) => p.address === root || p.address.startsWith(`${root}/`),
      );
      assert.ok(covered, `${root} is a token family without a page in this test`);
    }
  });

  for (const { address } of TOKEN_PAGES) {
    it(`${address} answers X-Robots-Tag: noindex in English and every language`, () => {
      for (const l of LOCALES) {
        const url = localePath(address, l);
        const tag = headerFor(url, "X-Robots-Tag");
        assert.ok(tag && /\bnoindex\b/.test(tag), `${url} has no noindex header (${tag})`);
        assert.equal(isTokenPath(url), true, `${url} is not seen as a token page`);
      }
    });
  }

  for (const source of new Set(TOKEN_PAGES.map((p) => p.source))) {
    it(`${source} says noindex in its metadata`, () => {
      assert.match(read(source), SAYS_NOINDEX);
    });
  }

  it("each token route hands its metadata to the page (generateMetadata is exported)", () => {
    for (const dir of [
      "c/[token]",
      "check",
      "check/[number]",
      "pay/[token]",
      "join/[token]",
      "documents/sign/[id]",
      "s/[token]",
      "auth/magic",
      "live",
      "live/[token]",
    ])
      assert.match(
        read(`src/app/[locale]/${dir}/page.tsx`),
        /export const generateMetadata = route\.generateMetadata;/,
        `${dir} does not export generateMetadata`,
      );
  });

  it("the sitemap lists none of them", () => {
    assert.deepEqual(
      listedPaths.filter((p) => isTokenPath(p)),
      [],
    );
  });

  it("the team-only motion catalogue is noindex, nofollow and not listed", () => {
    assert.match(
      read("src/app/[locale]/internal/motion/page.tsx"),
      /robots:\s*\{\s*index:\s*false,\s*follow:\s*false/,
    );
    assert.equal(
      listedPaths.some((p) => p.startsWith("/internal")),
      false,
    );
  });
});

describe("marketing pages are not noindex", () => {
  /**
   * The documents of the English snapshot that carry `seo.noIndex`, each with its reason. A page
   * that is not here must be indexable; a page here must be out of the sitemap.
   */
  const NOINDEX_DOCUMENTS = new Map([
    [
      "/careers",
      "a stub until real content exists (`careersVisible` is false); hidden, out of the sitemap",
    ],
    [
      "/status",
      "System status lives on status.academorix.com; this address is a stub, out of the sitemap",
    ],
    [
      "/check",
      "the certificate check: a typed number or a QR token is a credential (token family)",
    ],
    ["/resources/blog", "a shelf on /resources below six articles: the address redirects there"],
    ["/resources/guides", "a shelf on /resources below six playbooks: the address redirects there"],
    [
      "/resources/templates",
      "a shelf on /resources below six templates: the address redirects there",
    ],
    [
      "/resources/case-studies",
      "withdrawn until real content exists: the address redirects to /resources",
    ],
    [
      "/resources/webinars",
      "withdrawn until real content exists: the address redirects to /resources",
    ],
    ["/resources/help", "served by the Help Centre: the address redirects there"],
    [
      "/search",
      "the website search (ACA-2482): a result list is a copy of the site's own pages, kept out of search engines",
    ],
    [
      "/store",
      "the Apps store home (ACA-2603): kept out of search until the store opens in production",
    ],
  ]);

  it("only the documents on the allow list are noindex, each for its reason", () => {
    const noindex = pageDocs
      .filter(({ doc }) => doc.seo?.noIndex)
      .map(({ path }) => path)
      .sort();
    assert.deepEqual(noindex, [...NOINDEX_DOCUMENTS.keys()].sort());
  });

  it("every noindex document is out of the sitemap (and so is every shelf hub)", () => {
    for (const path of NOINDEX_DOCUMENTS.keys())
      assert.equal(listedPaths.includes(path), false, `${path} is listed`);
    for (const hub of shelfHubs) assert.equal(listedPaths.includes(hub), false, `${hub} is listed`);
  });

  it("every listed page is indexable in English, and carries no noindex header in any language", () => {
    const byPath = new Map(pageDocs.map(({ path, doc }) => [path, doc]));
    for (const path of listedPaths) {
      const doc = byPath.get(path);
      if (doc) assert.equal(docIndexing(doc, "en").noIndex, false, `${path} is noindex`);
      for (const l of LOCALES) {
        const url = localePath(path, l);
        assert.equal(headerFor(url, "X-Robots-Tag"), undefined, `${url} carries X-Robots-Tag`);
      }
    }
  });

  it("the pages the audit named are indexable: the product, the pricing, the sports and the legal pages", () => {
    const byPath = new Map(pageDocs.map(({ path, doc }) => [path, doc]));
    for (const path of [
      "/",
      "/pricing",
      "/product",
      "/product/schedule",
      "/sports/football",
      "/solutions/clubs",
      "/legal/privacy",
      "/about",
      "/press",
    ]) {
      const doc = byPath.get(path);
      assert.ok(doc, `${path} is not a document of the snapshot`);
      assert.equal(docIndexing(doc, "en").noIndex, false, `${path} is noindex`);
    }
  });

  it("a translated page is noindex only when it stands in English or is a draft legal translation", () => {
    const page = { _type: "page", seo: {} };
    assert.equal(docIndexing(page, "ar").noIndex, false);
    assert.equal(docIndexing({ ...page, englishFallback: true }, "ar").noIndex, true);
    assert.equal(docIndexing({ _type: "legal", seo: {} }, "ar").noIndex, true);
    assert.equal(docIndexing({ _type: "legal", seo: {} }, "en").noIndex, false);
  });

  it("no source file writes noindex outside the allow list", () => {
    /** Files that write `index: false` or `noIndex: true`, each with its reason. */
    const ALLOWED_SOURCES = new Map([
      ["src/app/[locale]/internal/motion/page.tsx", "the team-only motion catalogue"],
      ["src/components/auth/magic-link-route.tsx", "token page: the sign-in link"],
      [
        "src/components/join/join-route.tsx",
        "token page: the family invite and the document to sign",
      ],
      ["src/components/land/routes/certificate-route.tsx", "token page: the certificate check"],
      ["src/components/pay/pay-route.tsx", "token page: the pay link"],
      ["src/components/share/share-route.tsx", "token page: the share link"],
      // ACA-2952 (v2 found them missing): the account deletion link and the live score link.
      [
        "src/components/account-deletion/confirm-route/confirm-route.tsx",
        "token page: the account deletion link",
      ],
      [
        "src/components/scoreboard/scoreboard-route/scoreboard-route.tsx",
        "token page: the live score link",
      ],
      [
        "src/components/land/routes/facts-route.tsx",
        "the facts page in a language whose headings are a draft",
      ],
      [
        "src/components/land/routes/compare-route.tsx",
        "the compare pages while unpublished, or in a language reading the English (ACA-3094)",
      ],
      [
        "src/functions/marketing/seo.function.ts",
        "the shared metadata: non-production origins, and `docIndexing`",
      ],
      [
        "src/functions/marketing/share-meta.function.ts",
        "the shared share metadata: `noIndex` option for personal pages",
      ],
      ["src/functions/marketing/indexing.function.ts", "the indexing rules (L2, L3)"],
    ]);
    const found = [];
    // The landing's components live in `src/components` since the structure pass (a bare `components`
    // folder no longer exists).
    for (const root of ["src"]) {
      for (const entry of readdirSync(join(WEB, root), { recursive: true })) {
        const file = `${root}/${entry}`;
        if (!/\.(ts|tsx)$/.test(file)) continue;
        // Documents are data (checked above, by path); generated Sanity types are not code.
        if (
          file.startsWith("src/constants/marketing/content/") ||
          file.startsWith("src/functions/sanity/")
        )
          continue;
        if (/\bindex:\s*false\b|\bnoIndex:\s*true\b/.test(read(file))) found.push(file);
      }
    }
    const unknown = found.filter((f) => !ALLOWED_SOURCES.has(f));
    assert.deepEqual(unknown, [], "a file writes noindex that is not on the allow list");
    const stale = [...ALLOWED_SOURCES.keys()].filter((f) => !found.includes(f));
    assert.deepEqual(stale, [], "an allow-listed file no longer writes noindex: drop it");
  });
});
