/**
 * Legal documents (ACA-2108, ACA-2547): the terms, privacy policy and DPA the landing renders are the
 * owner-approved Markdown of the current version, `apps/academorix/help/src/internal/policies/legal/v1.0.1/` (v1.0 with only the
 * company's registered name corrected), word for word, in English and Arabic.
 *
 *   0. every version (v1.0 frozen as production published it, v1.0.1 current) matches its own
 *      SHA256SUMS and the domain's `LEGAL_DOCUMENTS`; v1.0.1 differs from v1.0 in the company's name
 *      only and says so in its CHANGES; v1.0 still renders to the modules production served
 *      (sha256 of render("1.0") equals the production hashes, pinned here and in `ARCHIVED`, and a
 *      one-byte change to a v1.0 source, on a temporary copy, fails the check);
 *   1. the sources match their SHA256SUMS and the generated modules are current
 *      (`node packages/academorix/cli/bin/academorix.mjs gen legal --check`);
 *   2. each document, as the landing serves it from the local snapshot (`SANITY_DISABLED=1`: the
 *      English snapshot document, and its Arabic draft by the dictionary, exactly what the loader's
 *      `untranslated` returns), reads as the `.md` once Markdown syntax is stripped: same lines,
 *      same order (the summary sits in the hero, so it is compared after the version lines), and
 *      the contents list is the `.md`'s;
 *   3. Arabic is final (no notice, indexed), Russian and the other languages show the English text
 *      with the translation-pending notice, and the cookie policy, the delete-account page and the
 *      child safety standards are approved too: no draft notice, no Draft badge anywhere;
 *   4. Russian and the twelve JSON languages show the full English v1.0 text (no older translation
 *      mixed in), with the notice and noindex.
 *
 * Run: `pnpm --filter @academorix/landing test`.
 */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
  copyFileSync,
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

import "../../../../../packages/academorix/cli/src/core/scripts/structure/ts-resolve.script.mjs";

import { COMPANY_NAME, UNREGISTERED_NAME } from "../company-name-rule.mjs";
import { docLines, md, mdContents, mdLines, toc } from "../legal-v1-lines.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "..");
const C = "../../src/constants/marketing/content";
const { render, check, srcOf, OUT_EN, OUT_AR, SLUGS, VERSIONS, CURRENT, ARCHIVED } =
  await import("../../../../../packages/academorix/cli/src/core/scripts/gen/legal-v1.script.mjs");
const { LEGAL_DOCUMENTS, LEGAL_VERSION, documentsInForce } =
  await import("../../../../../packages/academorix/domain/src/core/platform/requirements.ts");
const { LOCAL_DOCS } = await import(`${C}/local.ts`);
const { dictionaryFor, draftDoc, translate } = await import(`${C}/translate.ts`);
const { toDictionary } = await import(`${C}/dictionaries.ts`);
const { AR, arabicDoc } = await import(`${C}/ar/index.ts`);
const { RU } = await import(`${C}/ru/index.ts`);
const { LEGAL_V1_STRINGS } = await import(`${C}/ar/legal-v1.generated.ts`);
const { docIndexing } = await import("../../src/functions/marketing/indexing.function.ts");

const en = (slug) => LOCAL_DOCS.legal.find((d) => d.slug === slug);

test("every version matches its SHA256SUMS; v1.0 still renders to the modules production served", () => {
  assert.deepEqual(VERSIONS, ["1.0", "1.0.1"]);
  assert.deepEqual(check(), []);
  assert.deepEqual(Object.keys(ARCHIVED), ["1.0"]);
});

/**
 * The SHA-256 of the two modules production served from v1.0 (generated at commit 1867a1d118), written
 * out here as well as in `ARCHIVED`, so neither the pin nor the text can move alone (CTO, FIG-88: the
 * hash proof of v1.0 holds only while it runs on every train).
 */
const PRODUCTION_V1_0 = {
  en: "7a5f15886275449a16bc95e394e9befcbe7097aba36db4f75a6a78a94bda068c",
  ar: "bfa1bcd2a3a08c66611e3feb8007ecae8959f2d19f8bd112e492043b84be4c79",
};
const sha256 = (text) => createHash("sha256").update(text).digest("hex");

test("v1.0 renders, in English and Arabic, to the exact modules production served", () => {
  assert.deepEqual(ARCHIVED["1.0"], PRODUCTION_V1_0);
  const out = render("1.0");
  assert.equal(sha256(out[OUT_EN]), ARCHIVED["1.0"].en, "en");
  assert.equal(sha256(out[OUT_AR]), ARCHIVED["1.0"].ar, "ar");
});

test("a one-byte change to a v1.0 source fails the v1.0 check (on a temporary copy)", async () => {
  const dir = mkdtempSync(join(tmpdir(), "legal-v1-"));
  try {
    mkdirSync(join(dir, "tools/scripts"), { recursive: true });
    copyFileSync(
      resolve(ROOT, "packages/academorix/cli/src/core/scripts/gen/legal-v1.script.mjs"),
      join(dir, "packages/academorix/cli/src/core/scripts/gen/legal-v1.script.mjs"),
    );
    cpSync(srcOf("1.0"), join(dir, "apps/academorix/help/src/internal/policies/legal/v1.0"), {
      recursive: true,
    });
    const copy = await import(
      pathToFileURL(join(dir, "packages/academorix/cli/src/core/scripts/gen/legal-v1.script.mjs"))
        .href
    );
    assert.deepEqual(copy.ARCHIVED["1.0"], PRODUCTION_V1_0);
    const untouched = copy.render("1.0");
    assert.equal(sha256(untouched[copy.OUT_EN]), PRODUCTION_V1_0.en, "the copy renders as v1.0");
    assert.equal(sha256(untouched[copy.OUT_AR]), PRODUCTION_V1_0.ar, "the copy renders as v1.0");

    // One byte: the title's "service" becomes "Service".
    const file = join(dir, "apps/academorix/help/src/internal/policies/legal/v1.0/terms.en.md");
    const before = readFileSync(file);
    const after = Buffer.from(
      before.toString("utf8").replace("# Terms of service", "# Terms of Service"),
    );
    assert.equal(after.length, before.length);
    assert.equal(
      [...after].filter((b, k) => b !== before[k]).length,
      1,
      "exactly one byte differs",
    );
    writeFileSync(file, after);

    // The SHA256SUMS check refuses it ...
    assert.throws(() => copy.render("1.0"), /v1\.0\/terms\.en\.md: does not match SHA256SUMS/);
    assert.ok(
      copy.check().some((p) => /v1\.0\/terms\.en\.md: does not match SHA256SUMS/.test(p)),
      "check() reports the edited source",
    );

    // ... and with SHA256SUMS rewritten to match, the pinned production hashes still refuse it.
    const sums = join(dir, "apps/academorix/help/src/internal/policies/legal/v1.0/SHA256SUMS");
    writeFileSync(
      sums,
      readFileSync(sums, "utf8").replace(
        /^[0-9a-f]{64}( {2}terms\.en\.md)$/m,
        `${sha256(after)}$1`,
      ),
    );
    const changed = copy.render("1.0");
    assert.notEqual(sha256(changed[copy.OUT_EN]), PRODUCTION_V1_0.en);
    assert.notEqual(sha256(changed[copy.OUT_AR]), PRODUCTION_V1_0.ar);
    const problems = copy.check();
    assert.ok(
      problems.includes("legal-v1: v1.0 no longer renders to the English module production served"),
      problems.join("\n"),
    );
    assert.ok(
      problems.includes("legal-v1: v1.0 no longer renders to the Arabic module production served"),
      problems.join("\n"),
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("every train runs legal-v1.mjs --check (full-checks.sh static, run by full-checks.yml on train/**)", () => {
  const sh = readFileSync(
    resolve(ROOT, "packages/academorix/cli/src/core/scripts/ci/full-checks.sh"),
    "utf8",
  );
  const start = sh.indexOf("static_checks() {");
  const body = sh.slice(start, sh.indexOf("\n}", start));
  // Through `pnpm academorix gen legal --check`, which is exactly `node packages/academorix/cli/bin/academorix.mjs gen legal --check`.
  assert.match(body, /^\s*run "legal:check" pnpm academorix gen legal --check$/m);
  const { scripts } = JSON.parse(readFileSync(resolve(ROOT, "package.json"), "utf8"));
  assert.equal(
    scripts["legal:check"],
    "node packages/academorix/cli/bin/academorix.mjs gen legal --check",
  );
  assert.equal(scripts["legal:gen"], "node packages/academorix/cli/bin/academorix.mjs gen legal");
  const yml = readFileSync(resolve(ROOT, ".github/workflows/full-checks.yml"), "utf8");
  assert.match(yml, /branches: \[[^\]]*"train\/\*\*"[^\]]*\]/);
  assert.match(
    yml,
    /run: node packages\/academorix\/cli\/bin\/academorix\.mjs ci full-checks static$/m,
  );
});

test("v1.0.1 is current: the version the domain records and the site serves", () => {
  assert.equal(CURRENT, "1.0.1");
  assert.equal(LEGAL_VERSION, CURRENT);
  for (const kind of ["terms", "dpa", "privacy_notice"])
    assert.equal(documentsInForce(kind)?.version, CURRENT, kind);
  assert.match(
    readFileSync(OUT_EN, "utf8"),
    /from apps\/academorix\/docs\/src\/internal\/policies\/legal\/v1\.0\.1 \(ACA-2547\)/,
  );
  assert.match(
    readFileSync(OUT_AR, "utf8"),
    /from apps\/academorix\/docs\/src\/internal\/policies\/legal\/v1\.0\.1 \(ACA-2547\)/,
  );
});

test("LEGAL_DOCUMENTS carries both versions, each hash its folder's SHA256SUMS", () => {
  const FILE = { terms: "terms", dpa: "dpa", privacy_notice: "privacy" };
  const sums = (version) =>
    new Map(
      readFileSync(resolve(srcOf(version), "SHA256SUMS"), "utf8")
        .trim()
        .split("\n")
        .map((l) => [l.slice(66), l.slice(0, 64)]),
    );
  assert.equal(LEGAL_DOCUMENTS.length, VERSIONS.length * 6);
  for (const d of LEGAL_DOCUMENTS)
    assert.equal(
      d.sha256,
      sums(d.version).get(`${FILE[d.kind]}.${d.locale}.md`),
      `v${d.version} ${d.kind}.${d.locale}`,
    );
});

test("v1.0.1 changes only the company's registered name, and its CHANGES says so", () => {
  for (const slug of SLUGS)
    for (const lang of ["en", "ar"]) {
      const now = md(slug, lang, "1.0.1");
      const before = md(slug, lang, "1.0");
      assert.notEqual(now, before, `${slug}.${lang}`);
      assert.equal(now.includes(UNREGISTERED_NAME), false, `${slug}.${lang}`);
      assert.equal(now.replaceAll(COMPANY_NAME, UNREGISTERED_NAME), before, `${slug}.${lang}`);
    }
  const changes = readFileSync(resolve(srcOf("1.0.1"), "CHANGES.md"), "utf8").replace(/\s+/g, " ");
  for (const phrase of [
    "corrects the company's registered name to Figentra Technologies FZ-LLC",
    "Nothing else changed.",
    "Non-material correction.",
    "becomes current when the release that carries it reaches production, with no forced re-acceptance",
    "keeps the version (1.0) and the hash it accepted",
  ])
    assert.ok(changes.includes(phrase), phrase);
});

test("the sources match SHA256SUMS and the generated modules are current", () => {
  const out = render();
  for (const f of [OUT_EN, OUT_AR])
    assert.equal(
      readFileSync(f, "utf8"),
      out[f],
      `stale: run node packages/academorix/cli/bin/academorix.mjs gen legal`,
    );
});

for (const slug of SLUGS) {
  test(`${slug}: the English page is the approved text`, () => {
    const doc = en(slug);
    assert.deepEqual(docLines(doc), mdLines(md(slug, "en")));
    assert.deepEqual(toc(doc), mdContents(md(slug, "en")));
  });

  test(`${slug}: the Arabic page is the approved text`, () => {
    const { value, missing } = arabicDoc(en(slug));
    assert.deepEqual(missing, []);
    assert.deepEqual(docLines(value), mdLines(md(slug, "ar")));
    assert.deepEqual(toc(value), mdContents(md(slug, "ar")));
  });

  test(`${slug}: final in English and Arabic, a draft in Russian`, () => {
    const doc = en(slug);
    assert.ok(!doc.seo.noIndex, "English is indexed");
    assert.ok(!doc.translationPending);
    assert.deepEqual(doc.translationFinal, ["ar"]);
    assert.doesNotMatch(docLines(doc).join("\n"), /Pending legal review|\[|for counsel/);
    assert.equal(docIndexing(doc, "en").noIndex, false);

    const ar = arabicDoc(doc).value;
    assert.equal(ar.translationPending, false);
    assert.ok(!ar.seo.noIndex, "Arabic is indexed");
    assert.equal(docIndexing(ar, "ar").noIndex, false);

    const ru = draftDoc(doc, RU, "ru").value;
    assert.equal(ru.translationPending, true);
    assert.equal(ru.seo.noIndex, true);
    assert.equal(docIndexing(ru, "ru").noIndex, true);
  });
}

/**
 * Russian and the twelve JSON languages, by locale code. `ar.json` and `ru.json` are the generated
 * asset copies of the TypeScript dictionaries (ACA-2031): Russian is `RU`, Arabic is final.
 */
const I18N = resolve(ROOT, "apps/academorix/landing/public/i18n");
const OTHER = {
  ru: RU,
  ...Object.fromEntries(
    readdirSync(I18N)
      .filter((f) => f.endsWith(".json") && f !== "ar.json" && f !== "ru.json")
      .map((f) => [
        f.slice(0, -5),
        toDictionary(JSON.parse(readFileSync(resolve(I18N, f), "utf8"))),
      ]),
  ),
};

for (const slug of SLUGS)
  test(`${slug}: Russian and the twelve languages show the full English v1.0, with the notice`, () => {
    const doc = en(slug);
    assert.equal(Object.keys(OTHER).length, 13);
    for (const [locale, dict] of Object.entries(OTHER)) {
      const { value } = draftDoc(doc, dict, locale);
      assert.deepEqual(docLines(value), docLines(doc), locale);
      assert.deepEqual(value.sections, doc.sections, locale);
      assert.equal(value.translationPending, true, locale);
      assert.equal(value.seo.noIndex, true, locale);
      // the loader's on-demand languages translate with the same dictionary choice
      assert.deepEqual(
        translate(doc, dictionaryFor(doc, dict, locale)).value.sections,
        doc.sections,
      );
    }
    // Arabic keeps its approved dictionary.
    assert.equal(dictionaryFor(doc, AR, "ar"), AR);
  });

test("the cookie policy, the delete-account page and the child safety standards are approved (owner, 27 Nov)", () => {
  for (const slug of ["cookies", "delete-account", "child-safety"]) {
    const doc = en(slug);
    assert.ok(!doc.seo.noIndex, slug);
    assert.deepEqual(doc.translationFinal, ["en", "ar"], slug);
    assert.equal(doc.updated, "2026-11-27", slug);
    // No review notice, no draft wording, no effective-date placeholder anywhere in the page.
    const text = JSON.stringify(doc);
    assert.doesNotMatch(
      text,
      /Pending legal review|a draft prepared for review|to be set on approval/,
      slug,
    );
    assert.equal(doc.sections[1].blocks[0].heading, undefined, slug);
    assert.equal(docIndexing(doc, "en").noIndex, false, slug);
    const ar = arabicDoc(doc);
    assert.deepEqual(ar.missing, [], slug);
    assert.equal(ar.value.translationPending, false, slug);
    assert.ok(!ar.value.seo.noIndex, slug);
    assert.equal(docIndexing(ar.value, "ar").noIndex, false, slug);
  }
});

test("no other Arabic dictionary entry overrides the approved v1.0 Arabic", () => {
  for (const [k, v] of Object.entries(LEGAL_V1_STRINGS)) assert.equal(AR.strings[k], v, k);
});

/** Every string inside a value (documents, dictionaries). */
const stringsIn = (value) =>
  typeof value === "string"
    ? [value]
    : Array.isArray(value)
      ? value.flatMap(stringsIn)
      : value && typeof value === "object"
        ? Object.values(value).flatMap(stringsIn)
        : [];

/** The unregistered form v1.0 printed (from the guard's own constant: the guard reads this file). */
const UNREGISTERED = new RegExp(UNREGISTERED_NAME);

test("v1.0.1 is current, and no page serves v1.0 text once it is (ACA-2547)", () => {
  assert.equal(CURRENT, "1.0.1");
  const frozen = render("1.0");
  const current = render(CURRENT);
  // The strings only v1.0 printed (English and Arabic): the sentences that named the company by
  // the unregistered form v1.0.1 corrects. Everything else is the same text in both versions.
  const now = new Set([...stringsIn(current.docs), ...current.strings.values()]);
  const onlyV10 = [...new Set([...stringsIn(frozen.docs), ...frozen.strings.values()])].filter(
    (s) => !now.has(s),
  );
  assert.ok(onlyV10.length >= 20, `v1.0 differs from v1.0.1 in ${onlyV10.length} strings`);
  for (const s of onlyV10) assert.match(s, UNREGISTERED, s);
  const served = {
    "generated modules": [readFileSync(OUT_EN, "utf8"), readFileSync(OUT_AR, "utf8")].join("\n"),
    "Arabic dictionary": JSON.stringify(AR.strings),
    "Russian dictionary": JSON.stringify(RU.strings),
    ...Object.fromEntries(
      readdirSync(I18N)
        .filter((f) => f.endsWith(".json"))
        .map((f) => [`public/i18n/${f}`, readFileSync(resolve(I18N, f), "utf8")]),
    ),
  };
  for (const slug of SLUGS) {
    const doc = en(slug);
    served[`${slug} (en)`] = JSON.stringify(doc);
    served[`${slug} (ar)`] = JSON.stringify(arabicDoc(doc).value);
    for (const [locale, dict] of Object.entries(OTHER))
      served[`${slug} (${locale})`] = JSON.stringify(draftDoc(doc, dict, locale).value);
  }
  for (const [where, text] of Object.entries(served)) {
    const found = onlyV10.filter((s) => text.includes(JSON.stringify(s).slice(1, -1)));
    assert.deepEqual(found, [], `${where} serves v1.0 text`);
    assert.doesNotMatch(text, UNREGISTERED, where);
  }
});

/*
 * The legal index (`/legal`, ACA-2108 X4): terms, privacy and DPA are v1.0, so neither the hero nor
 * their cards may call them pending, and since the owner approved the other three documents no card
 * carries a Draft badge. Both index documents are checked (`docs/pages.ts` and the landing's `docs/land/library.ts`), plus the
 * one the snapshot serves, in English, Arabic and Russian.
 */
const { CORE_PAGES } = await import(`${C}/docs/pages.ts`);
const { LAND_DOCS } = await import(`${C}/docs/land/index.ts`);

const INDEXES = {
  "docs/pages.ts": CORE_PAGES.find((d) => d._id === "page.legal"),
  "docs/land/library.ts": LAND_DOCS.find((d) => d._type === "page" && d.slug === "legal"),
  served: LOCAL_DOCS.page.find((d) => d.slug === "legal"),
};
const INDEX_LOCALES = {
  en: { of: (d) => ({ value: d, missing: [] }) },
  ar: { of: (d) => arabicDoc(d) },
  ru: { of: (d) => draftDoc(d, RU, "ru") },
};
/** "Each document is pending legal review" (before v1.0) and "a document marked Draft is still awaiting legal review" (before the approval), in en / ar / ru. */
const ALL_PENDING =
  /each document is pending|marked Draft|awaiting legal review|كل وثيقة بانتظار|Все документы ожидают/i;

for (const [where, index] of Object.entries(INDEXES))
  for (const [locale, { of }] of Object.entries(INDEX_LOCALES))
    test(`the legal index (${where}, ${locale}) shows terms, privacy and DPA as v1.0, and no document as a draft`, () => {
      assert.ok(index, `${where}: no /legal page`);
      const { value, missing } = of(index);
      if (locale !== "en") assert.deepEqual(missing, [], `${locale}: untranslated strings`);
      const hero = value.sections.find((s) => s._type === "hero");
      assert.doesNotMatch(hero.body, ALL_PENDING);
      assert.match(hero.body, /1\.0/, "the hero names version 1.0");
      const items = value.sections.find((s) => s._type === "linkGrid").items;
      const card = (slug) => items.find((i) => i.href === `/legal/${slug}`);
      for (const slug of [...SLUGS, "cookies", "delete-account", "child-safety"]) {
        assert.ok(card(slug), `${slug}: no card`);
        assert.equal(card(slug).badge, undefined, `${slug}: badge "${card(slug).badge}"`);
      }
    });
