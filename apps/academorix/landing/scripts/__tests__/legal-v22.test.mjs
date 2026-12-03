/**
 * Legal Framework v2.2 (legal and technical team approvals confirmed by management, 27 Nov 2026):
 * its nine public texts are built from `apps/academorix/docs/src/internal/policies/legal/v2.2` and NOT served until the owner flips the
 * server-side setting `legal.version` (`src/constants/marketing/content/legal-version.constant.ts`).
 *
 *   1. the sources match SHA256SUMS and the generated module is current
 *      (`packages/academorix/cli/src/core/scripts/gen/legal-v22.script.mjs --check`);
 *   2. the setting: "1.0" unless it is exactly "2.2"; the effective date only as a real ISO date;
 *   3. by default every environment serves v1.0: the same six documents, /legal/end-user-terms and
 *      /legal/responsible-ai do not exist, /trust is not pinned (the designed page: test 7);
 *   4. switched, the site serves the nine texts at the record's routes, each opening "Version 2.2 ·
 *      Not yet in effect" (no date) and reading line for line as its `.md`; final in English only;
 *   5. with an effective date, the version line names it;
 *   6. the texts hold none of the record's internal matter and no other form of the company's name;
 *   7. through the real loader, in a child process per setting (the server's data path): v1.0 by
 *      default, v2.2 and the Trust Center (never read from Sanity) when switched;
 *   8. the texts read the company's name and the legal contact from the settings (`{{company}}`,
 *      `{{legalContact}}`: `@academorix/domain` company-facts, the company-name rule's
 *      `COMPANY_NAME`), never a literal (another form of the name and the former licence are refused in them
 *      by `company-name.test.mjs`);
 *   9. the provider lists name the verified providers, the video analysis in the Netherlands is
 *      disclosed in the family consent's words, Sentry's place is stated, and nothing says "hosting
 *      region".
 *
 * Run: `pnpm --filter @academorix/landing test`.
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import "../../../../../packages/academorix/cli/src/core/scripts/structure/ts-resolve.script.mjs";

import {
  COMPANY_FORMS,
  COMPANY_NAME,
  EMIRATE,
  FORBIDDEN,
  UNREGISTERED_NAME,
} from "../company-name-rule.mjs";

const WEB = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const ROOT = resolve(WEB, "..", "..", "..");
const C = "../../src/constants/marketing/content";
const { COMPANY_FACTS, LEGAL_CONTACT_EMAIL } =
  await import("../../../../../packages/academorix/domain/src/core/company-facts.ts");
const {
  LEGAL,
  LEGAL_HUB_INTRO,
  LEGAL_HUB_INTRO_V22,
  LEGAL_V22_SLUGS,
  LEGAL_V22_TEXTS,
  fillLegalV22,
  legalDocs,
  legalHubIntro,
  legalTrustPage,
  legalV22VersionLine,
} = await import(`${C}/docs/legal.constant.ts`);
const { LEGAL_V1 } = await import(`${C}/docs/legal-v1.generated.ts`);
const { LEGAL_V22 } = await import(`${C}/docs/legal-v22.generated.ts`);
const { DEFAULT_LEGAL_SETTINGS, LEGAL_SETTINGS, isoDate, longDate, readLegalSettings } =
  await import(`${C}/legal-version.constant.ts`);
const { isPinned } = await import(`${C}/legal-pin.constant.ts`);
const { LOCAL_DOCS } = await import(`${C}/local.constant.ts`);
const { isLegalDraft } = await import(`${C}/translate.constant.ts`);
const { AR } = await import(`${C}/ar/index.ts`);
const { RU } = await import(`${C}/ru/index.ts`);
const { parse, render, OUT, SLUGS, TOKENS } =
  await import("../../../../../packages/academorix/cli/src/core/scripts/gen/legal-v22.script.mjs");

const V22 = { version: "2.2", effectiveDate: null };
const raw = (slug) =>
  readFileSync(
    resolve(ROOT, `apps/academorix/docs/src/internal/policies/legal/v2.2.1/${slug}.en.md`),
    "utf8",
  );
/** The settings a text names, filled as the rule and the company facts give them. */
const fill = (s) =>
  s.replaceAll("{{company}}", COMPANY_NAME).replaceAll("{{legalContact}}", LEGAL_CONTACT_EMAIL);
/** A `.md` as a reader sees it: its settings filled. */
const md = (slug) => fill(raw(slug));

/** The `.md` as lines of plain text: title, summary, then every heading, paragraph and row. */
function mdLines(src) {
  const lines = src.split("\n").map((l) => l.trim());
  const out = [];
  let contents = false;
  for (const l of lines) {
    if (l === "" || l === "**Version 2.2.1**") continue;
    if (l === "## Contents") {
      contents = true;
      continue;
    }
    if (contents && l.startsWith("- ")) continue;
    contents = false;
    out.push(l.replace(/^#+ /, "").replace(/^- /, ""));
  }
  return out;
}

/** A served v2.2 document as lines: title, summary (hero), then every block (version line left out). */
function docLines(doc) {
  const hero = doc.sections.find((s) => s._type === "hero");
  const prose = doc.sections.find((s) => s._type === "prose");
  const [, ...rest] = prose.blocks;
  return [
    hero.title,
    hero.body,
    ...rest.flatMap((b) => [b.heading, ...b.paragraphs, ...(b.bullets ?? [])].filter(Boolean)),
  ];
}

/** Every string of a value. */
const strings = (v) =>
  typeof v === "string"
    ? [v]
    : Array.isArray(v)
      ? v.flatMap(strings)
      : v && typeof v === "object"
        ? Object.values(v).flatMap(strings)
        : [];

test("1: the v2.2 sources match SHA256SUMS and the generated module is current", () => {
  assert.deepEqual(SLUGS, [...LEGAL_V22_SLUGS, "trust"]);
  assert.equal(
    readFileSync(OUT, "utf8"),
    render().text,
    "stale: run node packages/academorix/cli/bin/academorix.mjs gen legal-v22",
  );
});

test("2: legal.version is 1.0 unless exactly 2.2; the effective date only as a real ISO date", () => {
  assert.deepEqual(DEFAULT_LEGAL_SETTINGS, { version: "1.0", effectiveDate: null });
  assert.deepEqual(readLegalSettings({}), DEFAULT_LEGAL_SETTINGS);
  for (const v of ["", "2", "2.1", "v2.2", "latest", "1.0"])
    assert.equal(readLegalSettings({ LEGAL_VERSION: v }).version, "1.0", v);
  assert.equal(readLegalSettings({ LEGAL_VERSION: " 2.2 " }).version, "2.2");
  assert.equal(isoDate("2027-01-15"), "2027-01-15");
  for (const d of [undefined, "", "2027-02-30", "15 January 2027", "2027-1-5", "tomorrow"])
    assert.equal(isoDate(d), null, String(d));
  assert.equal(longDate("2027-01-15"), "15 January 2027");
  // This test process runs with the environment's setting: the default unless someone flipped it.
  if (!process.env.LEGAL_VERSION) assert.deepEqual(LEGAL_SETTINGS, DEFAULT_LEGAL_SETTINGS);
});

test("3: by default v1.0 is served, unchanged, and /trust is the designed page", () => {
  const docs = legalDocs(DEFAULT_LEGAL_SETTINGS);
  assert.deepEqual(
    docs.map((d) => d.slug),
    ["terms", "privacy", "dpa", "cookies", "delete-account", "child-safety"],
  );
  // `LEGAL` (what the loader serves) is the set of this server's setting.
  assert.deepEqual(LEGAL, legalDocs(LEGAL_SETTINGS));
  const terms = docs.find((d) => d.slug === "terms");
  assert.deepEqual(terms.sections[1].blocks[0].paragraphs, [
    LEGAL_V1.terms.version,
    LEGAL_V1.terms.prevails,
  ]);
  // Each text prints only its version (a version is in effect from its release): the Terms keep
  // v1.0.2's line (v1.0.3 carries them byte for byte), the privacy notice and the DPA print v1.0.3.
  assert.equal(LEGAL_V1.terms.version, "Version 1.0.2");
  assert.equal(LEGAL_V1.privacy.version, "Version 1.0.3");
  assert.equal(LEGAL_V1.dpa.version, "Version 1.0.3");
  assert.equal(legalTrustPage(DEFAULT_LEGAL_SETTINGS), null);
  assert.equal(isPinned("page", "trust", DEFAULT_LEGAL_SETTINGS), false);
  assert.equal(isPinned("page", "trust", V22), true);
  assert.equal(legalHubIntro(DEFAULT_LEGAL_SETTINGS), LEGAL_HUB_INTRO);
  assert.doesNotMatch(JSON.stringify(docs), /Not yet in effect|Version 2\.2/);
  // The snapshot, the designed /trust page and the loader are held under each setting in test 7.
  assert.ok(LOCAL_DOCS.page.some((d) => d.slug === "trust"));
});

test("4: switched to 2.2, the nine texts are served at the record's routes, not yet in effect", () => {
  const docs = legalDocs(V22);
  assert.deepEqual(
    docs.map((d) => d.slug),
    [
      "terms",
      "end-user-terms",
      "privacy",
      "dpa",
      "cookies",
      "delete-account",
      "child-safety",
      "responsible-ai",
    ],
  );
  const trust = legalTrustPage(V22);
  assert.equal(trust.path, "/trust");
  assert.equal(trust._type, "page");
  for (const [slug, doc] of [...docs.map((d) => [d.slug, d]), ["trust", trust]]) {
    const blocks = doc.sections.find((s) => s._type === "prose").blocks;
    assert.deepEqual(blocks[0], { paragraphs: ["Version 2.2.1 · Not yet in effect"] }, slug);
    // No date on the page: `updated` (the approval day) is only the sitemap's lastmod.
    assert.doesNotMatch(
      JSON.stringify(doc.sections),
      /Effective \d|\b20\d\d-\d\d-\d\d\b|\b\d{1,2} (January|February|March|April|May|June|July|August|September|October|November|December) 20\d\d\b/,
      `${slug}: a date`,
    );
    assert.deepEqual(docLines(doc), mdLines(md(slug)), `${slug}: not ${slug}.en.md`);
    assert.equal(doc.title, LEGAL_V22[slug].title);
  }
  for (const doc of docs) {
    assert.deepEqual(doc.translationFinal, ["en"], doc.slug);
    assert.equal(isLegalDraft(doc, "en"), false, doc.slug);
    // The record holds no translation: Arabic and Russian show the English with the notice.
    assert.equal(isLegalDraft(doc, "ar"), true, doc.slug);
    assert.equal(isLegalDraft(doc, "ru"), true, doc.slug);
  }
  assert.equal(legalHubIntro(V22), LEGAL_HUB_INTRO_V22);
  assert.ok(AR.strings[LEGAL_HUB_INTRO_V22], "ar translates the v2.2 /legal intro");
  assert.ok(RU.strings[LEGAL_HUB_INTRO_V22], "ru translates the v2.2 /legal intro");
});

test("5: an effective date set by the owner is named in every version line", () => {
  const set = { version: "2.2", effectiveDate: "2027-01-15" };
  assert.equal(legalV22VersionLine(set), "Version 2.2.1 · Effective 15 January 2027");
  for (const doc of [...legalDocs(set), legalTrustPage(set)])
    assert.deepEqual(doc.sections.find((s) => s._type === "prose").blocks[0].paragraphs, [
      "Version 2.2.1 · Effective 15 January 2027",
    ]);
});

/** The record's internal matter, which never reaches a public text. */
const INTERNAL =
  /Release gate|reconciliation inventory|Master Decision Register|Technical Implementation Checklist|Legal Compliance Checklist|Provider Reconciliation|Data Breach Response Procedure|App Store Compliance Checklist|Version Control Register|INTERNAL RECORD|Approval Confirmed by Management|Pending release authorization|sign-off|\bTBD\b|\(verify|to verify|must be verified before release|before release|before publication|privacy@academorix\.com|\bNeon\b|Roboflow|draft inventory|this draft|Counsel must/i;

test("6: the texts hold no internal record matter and no other form of the company's name", () => {
  const all = [...legalDocs(V22), legalTrustPage(V22)];
  const law = legalDocs(V22)
    .find((d) => d.slug === "terms")
    .sections.find((s) => s._type === "prose")
    .blocks.find((b) => b.anchor === "law");
  const courts = law.paragraphs.filter((p) => FORBIDDEN.test(p));
  for (const doc of all) {
    for (const s of strings(doc)) {
      assert.doesNotMatch(s, INTERNAL, `${doc.slug}: "${s.slice(0, 100)}"`);
      assert.doesNotMatch(
        s,
        COMPANY_FORMS,
        `${doc.slug}: the company-name rule: "${s.slice(0, 100)}"`,
      );
      // The courts' emirate (decision 24, CTO-approved EMIRATE_ONLY entry) and only there.
      if (FORBIDDEN.test(s))
        assert.ok(courts.includes(s), `${doc.slug}: the company-name rule: "${s.slice(0, 100)}"`);
    }
  }
  // Academy Terms 20 as the record says: UAE law, 30 days amicable, the emirate's courts for B2B,
  // mandatory local rights unaffected.
  assert.equal(courts.length, 1);
  assert.match(courts[0], /^UAE law applies\. .*amicable resolution for 30 days/);
  assert.match(courts[0], EMIRATE);
  assert.match(courts[0], /Competent courts of \S.* have jurisdiction for B2B disputes/);
  assert.match(courts[0], /Local consumer, child and data protection rights remain unaffected\.$/);
  // The texts that name the provider name it as the company-name rule says.
  for (const slug of ["terms", "end-user-terms", "privacy", "dpa"]) {
    const text = strings(legalDocs(V22).find((d) => d.slug === slug)).join("\n");
    assert.ok(text.includes(`${COMPANY_NAME} (Figentra), trading as Academorix`), slug);
    assert.doesNotMatch(text, COMPANY_FORMS, slug);
  }
  // No placeholder is left: the courts and the providers are filled.
  const placeholders = new Set(
    all.flatMap((d) => strings(d).flatMap((s) => s.match(/\[[^\]]+\]/g) ?? [])),
  );
  assert.deepEqual([...placeholders], []);
});

/** Runs the loader probe under an environment; its one line of JSON. */
function probe(env) {
  const flags = process.execArgv.filter((a) => /^--(experimental|no-warnings)/.test(a));
  const base = { ...process.env };
  delete base.LEGAL_VERSION;
  delete base.LEGAL_EFFECTIVE_DATE;
  const r = spawnSync(
    process.execPath,
    [...flags, resolve(WEB, "scripts/legal-version-probe.mjs")],
    { env: { ...base, ...env }, encoding: "utf8", cwd: WEB },
  );
  assert.equal(r.status, 0, r.stderr);
  return JSON.parse(r.stdout.trim().split("\n").at(-1));
}

test("7: through the real loader, v1.0 is served by default", () => {
  const p = probe({});
  assert.deepEqual(p.settings, { version: "1.0", effectiveDate: null });
  assert.deepEqual(p.legalSlugs, [
    "terms",
    "privacy",
    "dpa",
    "cookies",
    "delete-account",
    "child-safety",
  ]);
  assert.deepEqual(p.terms.first, [LEGAL_V1.terms.version, LEGAL_V1.terms.prevails]);
  assert.equal(p.endUserTerms, null, "/legal/end-user-terms exists on v1.0");
  assert.equal(p.responsibleAi, null, "/legal/responsible-ai exists on v1.0");
  assert.equal(p.trust.sectionTypes[0], "trustHero", "/trust is the designed page");
  assert.equal(p.sanityReadLegal, false);
});

test("7: through the real loader, v2.2 and the Trust Center are served when switched", () => {
  const p = probe({ LEGAL_VERSION: "2.2" });
  assert.deepEqual(p.settings, { version: "2.2", effectiveDate: null });
  assert.deepEqual(p.legalSlugs, [...LEGAL_V22_SLUGS]);
  assert.deepEqual(p.terms.first, ["Version 2.2.1 · Not yet in effect"]);
  assert.equal(p.terms.title, "Academy Terms of Service");
  assert.equal(p.endUserTerms.title, "End User Terms of Use");
  assert.equal(p.responsibleAi.title, "Responsible AI & Video Analytics Policy");
  // Arabic: the English text, with the notice and out of the index (English prevails).
  assert.deepEqual(p.termsAr.first, ["Version 2.2.1 · Not yet in effect"]);
  assert.equal(p.termsAr.translationPending, true);
  assert.equal(p.termsAr.noIndex, true);
  assert.deepEqual(p.trust.sectionTypes, ["hero", "prose"]);
  assert.equal(p.trust.title, "Trust Center");
  assert.deepEqual(p.trust.first, ["Version 2.2.1 · Not yet in effect"]);
  assert.equal(p.trustInList, "Trust Center");
  assert.equal(p.sanityReadTrust, false, "the v2.2 /trust page was read from Sanity");
  assert.equal(p.sanityReadLegal, false);

  const dated = probe({ LEGAL_VERSION: "2.2", LEGAL_EFFECTIVE_DATE: "2027-01-15" });
  assert.deepEqual(dated.terms.first, ["Version 2.2.1 · Effective 15 January 2027"]);
  // A typo never publishes v2.2.
  assert.deepEqual(probe({ LEGAL_VERSION: "2.2.0" }).legalSlugs, [
    "terms",
    "privacy",
    "dpa",
    "cookies",
    "delete-account",
    "child-safety",
  ]);
});

test("8: the texts read the company and the legal contact from the settings, never a literal", () => {
  // One source: the rule's COMPANY_NAME is the company facts' legal name.
  assert.equal(COMPANY_NAME, COMPANY_FACTS.legalName);
  assert.deepEqual(TOKENS, ["company", "legalContact"]);
  const LITERAL = /Figentra\sTechnologies|@academorix\.com\b/i;
  for (const slug of SLUGS) {
    const src = raw(slug);
    assert.doesNotMatch(src, LITERAL, `${slug}.en.md writes a literal`);
    assert.ok(src.includes("{{legalContact}}"), `${slug}.en.md names the legal contact`);
    assert.doesNotMatch(JSON.stringify(LEGAL_V22[slug]), LITERAL, `${slug}: the generated module`);
    assert.doesNotMatch(JSON.stringify(LEGAL_V22_TEXTS[slug]), /\{\{|\}\}/, `${slug}: unfilled`);
  }
  const served = [...legalDocs(V22), legalTrustPage(V22)];
  for (const doc of served)
    assert.doesNotMatch(JSON.stringify(doc), /\{\{|\}\}/, doc.slug ?? "trust");
  for (const slug of ["terms", "end-user-terms", "privacy", "dpa"]) {
    const text = strings(legalDocs(V22).find((d) => d.slug === slug)).join("\n");
    assert.ok(text.includes(`${COMPANY_FACTS.legalName} (Figentra), trading as Academorix`), slug);
  }
  for (const doc of served)
    assert.ok(strings(doc).join("\n").includes(LEGAL_CONTACT_EMAIL), `${doc.slug ?? "trust"}`);
  // The fill refuses what it does not know; the generator refuses a literal or an unknown setting.
  assert.equal(
    fillLegalV22("{{company}}, {{legalContact}}"),
    `${COMPANY_NAME}, ${LEGAL_CONTACT_EMAIL}`,
  );
  for (const bad of ["{{licence}}", "{{company}", "{{ company }}"])
    assert.throws(() => fillLegalV22(bad), /legal v2\.2/, bad);
  const doc = (line) =>
    `# T\n\n**Version 2.2.1**\n\nS ${line}\n\n## Contents\n\n- 1\\. A\n\n## 1. A\n\nS ${line}\n`;
  assert.equal(parse("x.en.md", doc("{{company}}")).summary, "S {{company}}");
  // Any typed name is refused, the registered one included: the texts write {{company}}.
  for (const bad of [
    COMPANY_NAME,
    UNREGISTERED_NAME,
    "privacy@academorix.com",
    "{{licenceNumber}}",
    "{{company}",
  ])
    assert.throws(() => parse("x.en.md", doc(bad)), /legal-v22/, bad);
});

/**
 * The final family consent copy (CTO ruling 27 Nov; Sweden for Amazon Bedrock since 28 Nov, ACA-2543, as
 * the live consent screen says, corrected in v2.2.1, ACA-3058): the same words on every page that discloses it.
 */
const PROCESSING =
  "Some features process data outside Qatar: AI features in Sweden (Amazon Bedrock) and the United States (Anthropic), and video analysis in the Netherlands (Google Cloud). Only the results are kept, and they're stored in Qatar.";
/** The website's one AI sentence (ACA-2817), word for word, in the v2.2.1 texts (ACA-3058). */
const AI_WHERE =
  "Academorix AI requests are processed in the United States or the European Union, and are not used to train models";
const SENTRY =
  "error monitoring, Germany (EU); no personal data: no user, IP, screenshots or replay";

test("9: providers from facts, the video analysis disclosed, no vague hosting region", () => {
  const text = (slug) =>
    strings(slug === "trust" ? legalTrustPage(V22) : legalDocs(V22).find((d) => d.slug === slug));
  // The video analysis GPU processing, in the consent's words, on the four pages that disclose it.
  for (const slug of ["privacy", "dpa", "responsible-ai", "trust"]) {
    const all = text(slug).join("\n");
    assert.ok(all.includes(PROCESSING), `${slug}: the consent's processing sentence`);
    assert.match(all, /Google Cloud[^.]*Netherlands \(europe-west4\)[^.]*transient/, slug);
    assert.ok(all.includes(AI_WHERE), `${slug}: the one AI sentence`);
  }
  // Amazon Bedrock runs in Sweden (eu-north-1); no v2.2.1 page names Ireland (ACA-3058).
  for (const slug of [...LEGAL_V22_SLUGS, "trust"])
    assert.doesNotMatch(text(slug).join("\n"), /Ireland/, slug);
  // The three provider lists: every provider, Sentry's place, the opt-in ones only when turned on.
  const PROVIDERS = [
    "Google Cloud: primary hosting and storage, Doha, Qatar (me-central1)",
    "Encore Cloud: deployment and operations",
    "Cloudflare: edge network (global)",
    "Stripe: payments",
    "Resend: email",
    "Expo: push notifications",
    `Sentry: ${SENTRY}`,
    "Anthropic: AI analysis (Claude), United States, the default AI provider",
    "Amazon Bedrock: AI analysis, Sweden (eu-north-1), the fallback AI provider",
    "video-analysis GPU processing, Netherlands (europe-west4); transient, no storage",
    "Better Stack: monitoring and status page",
    "Twilio and Unifonic (SMS), Footbar (wearables) and PostHog (product analytics): only when the academy turns the feature on",
  ];
  for (const slug of ["privacy", "dpa", "trust"]) {
    const rows = text(slug);
    for (const p of PROVIDERS)
      assert.ok(
        rows.some((r) => r.includes(p)),
        `${slug}: ${p}`,
      );
  }
  assert.ok(
    text("dpa").some((r) => r.startsWith("Google Cloud EMEA: video-analysis GPU processing")),
  );
  assert.ok(text("cookies").join("\n").includes(`Sentry (${SENTRY})`), "cookies: Sentry's place");
  for (const slug of [...LEGAL_V22_SLUGS, "trust"])
    for (const s of text(slug)) {
      assert.doesNotMatch(
        s,
        /hosting region|location TBD|GlitchTip|Roboflow/i,
        `${slug}: "${s.slice(0, 80)}"`,
      );
    }
});
