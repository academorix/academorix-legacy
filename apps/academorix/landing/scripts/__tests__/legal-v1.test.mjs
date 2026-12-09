/**
 * Legal documents (ACA-2108, ACA-2547, ACA-2753): the terms, privacy policy and DPA the landing renders
 * are the owner-approved Markdown of the current version, `apps/academorix/docs/src/internal/policies/legal/v1.0.5/` (v1.0.4 with the
 * owner-signed interim EU hosting paragraph, ACA-3137; v1.0.4 is v1.0.3 with the
 * brand written in Arabic script in the Arabic privacy notice and DPA, ACA-3058; v1.0.3 is v1.0.2 with
 * the AI route in the privacy notice and the DPA, ACA-3058; v1.0.2 is v1.0.1 with the Terms' trial clause and
 * the "pilot agreement" naming; v1.0.1 is v1.0 with only the company's registered name corrected),
 * word for word, in English and Arabic.
 *
 *   0. every version (v1.0 frozen as production published it, v1.0.1 to v1.0.4 archived, v1.0.5 current)
 *      matches its own SHA256SUMS and the domain's `LEGAL_DOCUMENTS`; v1.0.1 differs from v1.0 in the
 *      company's name only and v1.0.2 differs from v1.0.1 in the Terms' version line, short-version
 *      bullet and clause 3 only, and each says so in its CHANGES; v1.0 and v1.0.1 still render to the
 *      modules production served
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

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "..", "..");
const C = "../../src/constants/marketing/content";
const { render, check, srcOf, OUT_EN, OUT_AR, SLUGS, VERSIONS, CURRENT, ARCHIVED } =
  await import("../../../../../packages/academorix/cli/src/core/scripts/gen/legal-v1.script.mjs");
const { LEGAL_DOCUMENTS, LEGAL_VERSION, documentsInForce } =
  await import("../../../../../packages/academorix/domain/src/core/platform/requirements.ts");
const { LOCAL_DOCS } = await import(`${C}/local.constant.ts`);
const { dictionaryFor, draftDoc, translate } = await import(`${C}/translate.constant.ts`);
const { toDictionary } = await import(`${C}/dictionaries.constant.ts`);
const { AR, arabicDoc } = await import(`${C}/ar/index.ts`);
const { RU } = await import(`${C}/ru/index.ts`);
const { LEGAL_V1_STRINGS } = await import(`${C}/ar/legal-v1.generated.ts`);
const { docIndexing } = await import("../../src/functions/marketing/indexing.function.ts");

const en = (slug) => LOCAL_DOCS.legal.find((d) => d.slug === slug);

test("every version matches its SHA256SUMS; v1.0 to v1.0.4 still render to the modules they were generated as", () => {
  assert.deepEqual(VERSIONS, ["1.0", "1.0.1", "1.0.2", "1.0.3", "1.0.4", "1.0.5"]);
  assert.deepEqual(check(), []);
  assert.deepEqual(Object.keys(ARCHIVED), ["1.0", "1.0.1", "1.0.2", "1.0.3", "1.0.4"]);
  for (const version of ["1.0.1", "1.0.2", "1.0.3", "1.0.4"]) {
    const out = render(version);
    assert.equal(sha256(out[OUT_EN]), ARCHIVED[version].en, `v${version} en`);
    assert.equal(sha256(out[OUT_AR]), ARCHIVED[version].ar, `v${version} ar`);
  }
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
    mkdirSync(join(dir, "packages/academorix/cli/src/core/scripts/gen"), { recursive: true });
    copyFileSync(
      resolve(ROOT, "packages/academorix/cli/src/core/scripts/gen/legal-v1.script.mjs"),
      join(dir, "packages/academorix/cli/src/core/scripts/gen/legal-v1.script.mjs"),
    );
    cpSync(srcOf("1.0"), join(dir, "apps/academorix/docs/src/internal/policies/legal/v1.0"), {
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
    const file = join(dir, "apps/academorix/docs/src/internal/policies/legal/v1.0/terms.en.md");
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
    const sums = join(dir, "apps/academorix/docs/src/internal/policies/legal/v1.0/SHA256SUMS");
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

/*
 * Where the check runs on a train. The repository holds the step (`full-checks.sh static_checks`, its
 * `legal:check` line); the train gate that runs it is the build box's (gates-fast, outside this
 * repository), not a GitHub workflow. GitHub is for deploying and distribution only (owner, 1 Dec
 * 2026, FIG-88, CI trim t5: `.github/workflows/full-checks.yml` runs by hand only, see
 * apps/academorix/docs/src/internal/runbooks/ci.md §0), and lanes never change gate files. So this
 * test no longer asserts a `.github` trigger (CTO ruling of 2 Dec 2026, ACA-3144); the box gate's
 * own line is owned by the train gate.
 */
test("the full checks run the legal check (full-checks.sh static, gen legal --check; the box train gate runs it)", () => {
  const sh = readFileSync(
    resolve(ROOT, "packages/academorix/cli/src/core/scripts/ci/full-checks.sh"),
    "utf8",
  );
  const start = sh.indexOf("static_checks() {");
  const body = sh.slice(start, sh.indexOf("\n}", start));
  // Through `pnpm academorix gen legal --check`, which is exactly `node packages/academorix/cli/bin/academorix.mjs gen legal --check`.
  assert.match(body, /^\s*run "legal:check" pnpm academorix gen legal --check$/m);
  const { scripts } = JSON.parse(readFileSync(resolve(ROOT, "package.json"), "utf8"));
  // `pnpm academorix` is the root script that runs the CLI, so the line above is exactly
  // `node packages/academorix/cli/bin/academorix.mjs gen legal --check` (the old `legal:check` and
  // `legal:gen` root scripts were folded into it).
  assert.equal(scripts.academorix, "node packages/academorix/cli/bin/academorix.mjs");
  // No `.github` assertion (see above): which machine runs the step is the box gate's concern.
});

test("v1.0.5 is current: the version the domain records and the site serves", () => {
  assert.equal(CURRENT, "1.0.5");
  assert.equal(LEGAL_VERSION, CURRENT);
  for (const kind of ["terms", "dpa", "privacy_notice"])
    assert.equal(documentsInForce(kind)?.version, CURRENT, kind);
  assert.match(
    readFileSync(OUT_EN, "utf8"),
    /from apps\/academorix\/docs\/src\/internal\/policies\/legal\/v1\.0\.5 \(ACA-3137\)/,
  );
  assert.match(
    readFileSync(OUT_AR, "utf8"),
    /from apps\/academorix\/docs\/src\/internal\/policies\/legal\/v1\.0\.5 \(ACA-3137\)/,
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

/** The lines of a Markdown source, as the line sets the two versions are compared by. */
const linesOf = (slug, lang, version) => md(slug, lang, version).split("\n");

test("v1.0.2 changes only the Terms' version line, short-version bullet and clause 3, and its CHANGES says so (ACA-2753)", () => {
  // The privacy notice and the DPA are the v1.0.1 files, byte for byte (so are their hashes).
  for (const slug of ["privacy", "dpa"])
    for (const lang of ["en", "ar"])
      assert.equal(md(slug, lang, "1.0.2"), md(slug, lang, "1.0.1"), `${slug}.${lang}`);
  for (const lang of ["en", "ar"]) {
    const before = linesOf("terms", lang, "1.0.1");
    const after = linesOf("terms", lang, "1.0.2");
    const gone = before.filter((l) => !after.includes(l));
    const added = after.filter((l) => !before.includes(l));
    // Out: the version line, the trial bullet, the one trial paragraph. In: the version line, the new
    // bullet, the two new paragraphs of clause 3 (so the file holds two more lines).
    assert.equal(gone.length, 3, `${lang}: lines removed: ${gone.join(" | ").slice(0, 200)}`);
    assert.equal(added.length, 4, `${lang}: lines added`);
    assert.equal(after.length, before.length + 2, `${lang}: line count`);
    // Every other line, in order, is the v1.0.1 text (blank lines aside: clause 3 gains one).
    assert.deepEqual(
      after.filter((l) => l !== "" && !added.includes(l)),
      before.filter((l) => l !== "" && !gone.includes(l)),
      `${lang}: the rest is v1.0.1`,
    );
  }
  const terms = {
    en: md("terms", "en", "1.0.2"),
    ar: md("terms", "ar", "1.0.2"),
  };
  // The version line: the version, no effective date written in, no draft marker anywhere.
  assert.match(terms.en, /^\*\*Version 1\.0\.2\*\*$/m);
  assert.match(terms.ar, /^\*\*الإصدار 1\.0\.2\*\*$/m);
  for (const text of Object.values(terms))
    assert.doesNotMatch(text, /Effective|يسري اعتباراً|[Dd]raft|counsel|مسودة|للمراجعة/);
  // Pilot agreement, apart from the free trial (the Arabic keeps both words).
  assert.match(terms.en, /invitation or pilot agreement/);
  assert.match(terms.ar, /اتفاقية البرنامج التجريبي \(Pilot Agreement\)/);
  assert.match(terms.ar, /تجربة مجانية/);
  // Clause 3: the invitation paragraph, then the 15-day trial paragraph, then the unchanged read-only one.
  const en3 = terms.en.slice(terms.en.indexOf("## 3. "), terms.en.indexOf("## 4. "));
  const paras = en3.split("\n\n");
  assert.match(
    paras[2],
    /^An Academy that joins by invitation from us starts on the terms set out in/,
  );
  assert.match(
    paras[3],
    /^While academies can sign up without an invitation, an Academy that signs up/,
  );
  assert.match(
    paras[4],
    /^If no plan is chosen by the end of the trial, the Academy's account becomes read-only/,
  );
  // The old unconditional promise is gone, in both languages.
  assert.doesNotMatch(terms.en, /^> - A new academy gets a 15-day free trial\./m);
  assert.doesNotMatch(terms.en, /^A new Academy starts with a free trial of 15 days/m);
  assert.doesNotMatch(terms.ar, /^> - تحصل كل أكاديمية جديدة على تجربة مجانية/m);

  const changes = readFileSync(resolve(srcOf("1.0.2"), "CHANGES.md"), "utf8").replace(/\s+/g, " ");
  for (const phrase of [
    "Owner decision of 29 November 2026",
    "pilot agreement",
    "Non-material.",
    "becomes current when the release that carries it reaches production, with no forced re-acceptance",
    "An academy that accepted v1.0 or v1.0.1 is not asked to accept again",
    '`supersedes: "1.0.1"`',
    "are the v1.0.1 files, byte for byte",
  ])
    assert.ok(changes.includes(phrase), phrase);
});

test("v1.0.3 changes only the AI route lines and version lines of the privacy notice and the DPA, and its CHANGES says so (ACA-3058)", () => {
  // The Terms are the v1.0.2 files, byte for byte (so are their hashes).
  for (const lang of ["en", "ar"])
    assert.equal(md("terms", lang, "1.0.3"), md("terms", lang, "1.0.2"), `terms.${lang}`);
  const changed = { privacy: 4, dpa: 3 };
  for (const [slug, n] of Object.entries(changed))
    for (const lang of ["en", "ar"]) {
      const before = linesOf(slug, lang, "1.0.2");
      const after = linesOf(slug, lang, "1.0.3");
      const gone = before.filter((l) => !after.includes(l));
      const added = after.filter((l) => !before.includes(l));
      // Out and in: the version line, the Anthropic and Amazon Bedrock lines (and privacy section 10).
      assert.equal(
        gone.length,
        n,
        `${slug}.${lang}: lines removed: ${gone.join(" | ").slice(0, 200)}`,
      );
      assert.equal(added.length, n, `${slug}.${lang}: lines added`);
      assert.equal(after.length, before.length, `${slug}.${lang}: line count`);
      assert.deepEqual(
        after.filter((l) => !added.includes(l)),
        before.filter((l) => !gone.includes(l)),
        `${slug}.${lang}: the rest is v1.0.2`,
      );
    }
  const enText = { privacy: md("privacy", "en", "1.0.3"), dpa: md("dpa", "en", "1.0.3") };
  const arText = { privacy: md("privacy", "ar", "1.0.3"), dpa: md("dpa", "ar", "1.0.3") };
  for (const text of Object.values(enText)) {
    assert.match(text, /^\*\*Version 1\.0\.3\*\*$/m);
    assert.match(
      text,
      /^- Anthropic — Academorix AI \(the Claude API\), the default AI provider,[^\n]*Processed in the United States;[^\n]*Requests that carry athlete data are not sent to it\.$/m,
    );
    assert.match(
      text,
      /^- Amazon Web Services \(Amazon Bedrock\) — [^\n]*every request that carries athlete data runs here\. Processed in the EU \(Sweden\); not used to train AI models\.$/m,
    );
    assert.doesNotMatch(text, /switches to it from the Claude API|Ireland|[Dd]raft|counsel/);
  }
  for (const text of Object.values(arText)) {
    assert.match(text, /^\*\*الإصدار 1\.0\.3\*\*$/m);
    assert.match(text, /^- Anthropic — أكاديموريكس AI /m);
    assert.match(text, /^- Amazon Web Services \(Amazon Bedrock\) — أكاديموريكس AI، /m);
    assert.doesNotMatch(text, /انتقلت Academorix إليه/);
  }
  // Privacy section 10 quotes the website's one AI sentence (ACA-2817), word for word.
  assert.ok(
    enText.privacy.includes(
      "Academorix AI requests are processed in the United States or the European Union, and are not used to train models",
    ),
  );
  assert.ok(
    arText.privacy.includes(
      "تُعالَج طلبات أكاديموريكس AI في الولايات المتحدة أو الاتحاد الأوروبي، ولا تُستخدم لتدريب النماذج",
    ),
  );
  const changes = readFileSync(resolve(srcOf("1.0.3"), "CHANGES.md"), "utf8").replace(/\s+/g, " ");
  for (const phrase of [
    "Owner decision of 2 December 2026",
    "The change is **material**",
    "`material: true`",
    '`supersedes: "1.0.2"`',
    "The Terms are the v1.0.2 files, byte for byte",
    "is asked to accept again",
  ])
    assert.ok(changes.includes(phrase), phrase);
});

test("v1.0.4 writes the brand in Arabic script in the Arabic privacy notice and DPA, changes nothing else, and its CHANGES says so (ACA-3058)", () => {
  // The Terms (both languages) and the English privacy notice and DPA are the v1.0.3 files, byte for byte.
  for (const lang of ["en", "ar"])
    assert.equal(md("terms", lang, "1.0.4"), md("terms", lang, "1.0.3"), `terms.${lang}`);
  for (const slug of ["privacy", "dpa"])
    assert.equal(md(slug, "en", "1.0.4"), md(slug, "en", "1.0.3"), `${slug}.en`);
  // The Arabic privacy notice and DPA are v1.0.3 with «أكاديموريكس» for the Latin "Academorix" in the
  // running text (owner ruling of 2 Dec 2026, FIG-88; CTO ruling of 3 Dec 2026) and nothing else: ten
  // lines, eight and two. The web address academorix.com is lower-case, so it stays.
  const changed = { privacy: 8, dpa: 2 };
  for (const [slug, n] of Object.entries(changed)) {
    const before = md(slug, "ar", "1.0.3");
    const after = md(slug, "ar", "1.0.4");
    assert.equal(
      after,
      before.replaceAll("Academorix", "أكاديموريكس"),
      `${slug}.ar: the name only`,
    );
    const was = before.split("\n");
    const now = after.split("\n");
    assert.equal(now.length, was.length, `${slug}.ar: line count`);
    assert.equal(now.filter((l, k) => l !== was[k]).length, n, `${slug}.ar: lines changed`);
    assert.doesNotMatch(after, /Academorix/, `${slug}.ar: the brand is written «أكاديموريكس»`);
    // The version line stays v1.0.3's (a non-material correction, as v1.0.1 kept v1.0's).
    assert.match(after, /^\*\*الإصدار 1\.0\.3\*\*$/m, `${slug}.ar: version line`);
  }
  assert.match(md("privacy", "ar", "1.0.4"), /academorix\.com/);
  const changes = readFileSync(resolve(srcOf("1.0.4"), "CHANGES.md"), "utf8").replace(/\s+/g, " ");
  for (const phrase of [
    "Owner ruling of 2 December 2026",
    "v1.0.3 is a published record and is never edited",
    "Nothing else changed.",
    "are the v1.0.3 files, byte for byte",
    "Non-material correction.",
    '`material: false`, `supersedes: "1.0.3"`',
    "An academy that accepted v1.0.3 is not asked to accept again",
  ])
    assert.ok(changes.includes(phrase), phrase);
});

test("v1.0.5 carries the owner-signed interim EU hosting words, changes nothing else, and its CHANGES says so (ACA-3137)", () => {
  // The lines that change, per document: the version line, the summary bullet, the hosting paragraph
  // (privacy section 10, DPA section 8, the Terms' section 12 sentence) and the sub-processor lines.
  const lines = (slug, lang, version) => md(slug, lang, version).split("\n");
  // Wave e4 (CTO, 3 Dec 2026): the Encore Cloud line keeps what Encore Cloud does and names no hosting
  // place (it said "into our Google Cloud project"); wave e5 (CTO, 3 Dec 2026, RULING-e5 item 5) drops
  // "receives tracing metadata", word for word.
  const ENCORE = {
    en: "- Encore Cloud — provides build and deployment tooling. It stores no academy data.",
    ar: "- Encore Cloud — يوفّر أدوات البناء والنشر. ولا يخزّن أي بيانات للأكاديميات.",
  };
  for (const lang of ["en", "ar"])
    for (const slug of ["terms", "privacy", "dpa"]) {
      const before = new Set(lines(slug, lang, "1.0.4"));
      const added = lines(slug, lang, "1.0.5").filter((l) => !before.has(l));
      assert.ok(added.length > 0, `${slug}.${lang}: changed`);
      // Every changed line is a version line, or names where data is hosted (or the move rules), or
      // is the Encore Cloud line in its e5 words.
      for (const l of added.filter((a) => a !== ENCORE[lang]))
        assert.match(
          l,
          lang === "en"
            ? /Version 1\.0\.5|Amazon Web Services|Milan|Italy|Gulf|Paused|location|instructs us/
            : /الإصدار 1\.0\.5|Amazon Web Services|ميلانو|إيطاليا|الخليج|متوقّف|موقع|المواقع|تُوجّهنا/,
          `${slug}.${lang}: ${l}`,
        );
      assert.doesNotMatch(md(slug, lang, "1.0.5"), /Google Cloud|\bGCP\b|me-central1/);
      if (slug !== "terms")
        assert.ok(
          lines(slug, lang, "1.0.5").includes(ENCORE[lang]),
          `${slug}.${lang}: Encore Cloud`,
        );
    }
  // The signed English words (package part 2a), word for word.
  const privacy = md("privacy", "en", "1.0.5");
  for (const signed of [
    "Academy data is hosted with Amazon Web Services. For now it is in Milan, Italy, because the Gulf locations are paused due to current circumstances. It returns to the Gulf when service resumes.",
    "Academy data, including backups, is hosted with Amazon Web Services (AWS), in one location at a time. Backups are kept in the same location as the data.",
    "European Union: Milan, Italy (AWS region eu-south-1) — Active (temporary).",
    "Our home locations are in the Gulf. We use the location in Italy only while no Gulf location can be used because of a provider outage or the impairment of a region.",
    "If an outage or the impairment of a region forces a move, we tell them in writing within 72 hours after the move starts, naming the location and the reason.",
    "Today it is stored in Italy, outside the UAE and Saudi Arabia.",
  ])
    assert.ok(privacy.includes(signed), signed);
  assert.ok(
    md("dpa", "en", "1.0.5").includes(
      "The Academy instructs us to host Customer Personal Data in the locations in this section, as their status sets out.",
    ),
  );
  for (const slug of ["terms", "privacy", "dpa"]) {
    assert.match(md(slug, "en", "1.0.5"), /^\*\*Version 1\.0\.5\*\*$/m, `${slug}.en`);
    assert.match(md(slug, "ar", "1.0.5"), /^\*\*الإصدار 1\.0\.5\*\*$/m, `${slug}.ar`);
  }
  const changes = readFileSync(resolve(srcOf("1.0.5"), "CHANGES.md"), "utf8").replace(/\s+/g, " ");
  for (const phrase of [
    "Signed by the owner, 3 Dec 2026 (FIG-88).",
    "v1.0.4 is a published record and is never edited",
    "Material change.",
    '`material: true`, `supersedes: "1.0.4"`',
    "`1.0.5+2026-12-03.1`",
    "Encore Cloud line (wave e4, CTO, 3 Dec 2026).",
  ])
    assert.ok(changes.includes(phrase), phrase);
  assert.doesNotMatch(changes, /Google Cloud|\bGCP\b|Doha|Qatar/);
});

test("the Terms pages serve the pilot trial clause, in English and Arabic, and no page serves the v1.0.1 trial sentences (ACA-2753)", () => {
  const OLD = {
    en: [
      "A new academy gets a 15-day free trial. If no plan is chosen by then, its account becomes read-only and nothing is deleted.",
      "A new Academy starts with a free trial of 15 days, with the features and limits of the Pro plan",
    ],
    ar: [
      "تحصل كل أكاديمية جديدة على تجربة مجانية لمدة 15 يوماً. وإذا لم تُختر خطة بحلول نهايتها",
      "تبدأ كل أكاديمية جديدة بتجربة مجانية مدتها 15 يوماً، بمزايا خطة Pro وحدودها",
    ],
  };
  const doc = en("terms");
  const served = {
    en: docLines(doc).join("\n"),
    ar: docLines(arabicDoc(doc).value).join("\n"),
  };
  assert.match(served.en, /Version 1\.0\.5/);
  assert.match(served.ar, /الإصدار 1\.0\.5/);
  assert.match(
    served.en,
    /An academy we invite starts on the terms of its invitation or pilot agreement/,
  );
  assert.match(served.ar, /اتفاقية البرنامج التجريبي/);
  for (const lang of ["en", "ar"])
    for (const old of OLD[lang]) assert.equal(served[lang].includes(old), false, old);
  // The generated modules hold the new sentences and no old one.
  const modules = readFileSync(OUT_EN, "utf8") + readFileSync(OUT_AR, "utf8");
  for (const old of [...OLD.en, ...OLD.ar]) assert.equal(modules.includes(old), false, old);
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
    assert.equal(doc.sections.find((s) => s._type === "prose").blocks[0].heading, undefined, slug);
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

test("no page serves v1.0 text once v1.0.1, and every later version, corrects the company name (ACA-2547)", () => {
  assert.equal(CURRENT, "1.0.5");
  const frozen = render("1.0");
  // v1.0.1 is the version that corrected the name; v1.0.2 changed the trial clause only, v1.0.3 the
  // AI route, v1.0.4 the brand's script in the Arabic privacy notice and DPA.
  const current = render("1.0.1");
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
const { CORE_PAGES } = await import(`${C}/docs/pages.constant.ts`);
const { LAND_DOCS } = await import(`${C}/docs/land/index.ts`);

const INDEXES = {
  "docs/pages.ts": CORE_PAGES.find((d) => d._id === "page.legal"),
  "docs/land/library.ts": LAND_DOCS.find((d) => d._type === "page" && d.slug === "legal"),
  served: LOCAL_DOCS.page.find((d) => d.slug === "legal"),
};
const { legalWordsOf } = await import(`${C}/legal-text.constant.ts`);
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
      // A language with a native review recorded translates every string; one without shows the
      // English index (fail closed, CTO rulings of 29 Nov 2026, ACA-2837: Russian today).
      if (locale !== "en" && legalWordsOf(locale) === "own")
        assert.deepEqual(missing, [], `${locale}: untranslated strings`);
      if (legalWordsOf(locale) === "approved")
        assert.deepEqual(value.sections, index.sections, `${locale}: the English index`);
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
