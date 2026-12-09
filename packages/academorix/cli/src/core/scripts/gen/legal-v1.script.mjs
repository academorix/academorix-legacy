#!/usr/bin/env node
/**
 * Legal documents v1.x (ACA-2108, ACA-2547): turns the owner-approved Markdown in
 * `apps/academorix/docs/src/internal/policies/legal/v<version>/` (terms, privacy, DPA; English and Arabic) into the data the landing
 * renders, so the site never parses Markdown at runtime and the text on the page is the approved
 * text, byte for byte.
 *
 *   node packages/academorix/cli/bin/academorix.mjs gen legal           # writes the two generated files (current version)
 *   node packages/academorix/cli/bin/academorix.mjs gen legal --check   # fails when a source of any version changed
 *                                             # (SHA256SUMS), a generated file is stale, or an
 *                                             # archived version no longer renders to the modules
 *                                             # production served from it (run by the web tests)
 *
 * Versions (`VERSIONS`, oldest first; the last is current and the only one the site serves):
 * - 1.0: the owner-approved text (23 Nov 2026), frozen in `apps/academorix/docs/src/internal/policies/legal/v1.0/` as production
 *   published it (commit 1867a1d118). Not written any more: `ARCHIVED` pins the SHA-256 of the two
 *   modules production served from it, and `--check` proves v1.0 still renders to exactly them.
 * - 1.0.1: v1.0 with only the company's registered name corrected (28 Nov 2026, ACA-2547), a
 *   non-material correction (`apps/academorix/docs/src/internal/policies/legal/v1.0.1/CHANGES.md`). Not written any more: `ARCHIVED` pins
 *   the SHA-256 of the two modules production served from it.
 * - 1.0.2: v1.0.1 with the Terms' trial clause and the "pilot agreement" naming (29 Nov 2026,
 *   ACA-2753), a non-material change (`apps/academorix/docs/src/internal/policies/legal/v1.0.2/CHANGES.md`); the privacy notice and the
 *   DPA are the v1.0.1 files byte for byte. Its Terms version line is "Version 1.0.2", with no
 *   effective date written in: a version is in effect from the release that carries it. Not written
 *   any more: `ARCHIVED` pins the SHA-256 of the two modules production served from it.
 * - 1.0.3: v1.0.2 with the AI route in the privacy notice and the DPA (2 Dec 2026, ACA-3058,
 *   ACA-2554): the Claude API is the default AI provider, Amazon Bedrock in Sweden its fallback and
 *   the only route for athlete data; a material change (`apps/academorix/docs/src/internal/policies/legal/v1.0.3/CHANGES.md`).
 *   The Terms are the v1.0.2 files byte for byte; the privacy notice and the DPA print "Version 1.0.3".
 *   Not written any more: `ARCHIVED` pins the SHA-256 of the two modules development generated from it.
 * - 1.0.4: v1.0.3 with the brand written in Arabic script («أكاديموريكس» for "Academorix") in the
 *   Arabic privacy notice and the Arabic DPA (3 Dec 2026, ACA-3058), a non-material correction
 *   (`apps/academorix/docs/src/internal/policies/legal/v1.0.4/CHANGES.md`). Every other file is the
 *   v1.0.3 file byte for byte, and the version lines are the v1.0.3 lines. Not written any more:
 *   `ARCHIVED` pins the SHA-256 of the two modules development generated from it.
 * - 1.0.5: v1.0.4 with the owner-signed interim EU hosting paragraph (3 Dec 2026, ACA-3137,
 *   FIG-88): academy data hosted with Amazon Web Services in Milan, Italy, for now, the Gulf
 *   locations paused due to current circumstances, in the privacy notice, the DPA and the Terms'
 *   data-location sentence; a material change (`apps/academorix/docs/src/internal/policies/legal/v1.0.5/CHANGES.md`).
 *   Every document prints "Version 1.0.5". Not written any more: `ARCHIVED` pins the SHA-256 of the two
 *   modules the repository generated from it (a signed record, never served: Hetzner pack D1).
 * - 1.0.6: v1.0.5 with the owner-signed Hetzner hosting (9 Dec 2026, ACA-4070; Hetzner pack parts 3
 *   and 4): academy data hosted with Hetzner Online GmbH in Helsinki, Finland, for now, a Hetzner
 *   sub-processor line, and the AWS line narrowed to the paused Gulf locations; a material change
 *   (`apps/academorix/docs/src/internal/policies/legal/v1.0.6/CHANGES.md`). Every document prints
 *   "Version 1.0.6".
 *
 * Writes, from the current version:
 * - `apps/academorix/landing/src/constants/marketing/content/docs/legal-v1.generated.ts`: the three English documents
 *   (title, version line, "English prevails" line, summary, the short version, numbered clauses
 *   with their anchors), read by `docs/legal.ts`;
 * - `apps/academorix/landing/src/constants/marketing/content/ar/legal-v1.generated.ts`: English → Arabic for every string
 *   of those documents, paired block by block with the `.ar.md`, spread into `ar/legal.ts` STRINGS.
 *
 * The Markdown shape it accepts (and refuses anything else): `# Title`, `**version line**`, the
 * "English prevails" paragraph, the summary paragraph, `## Contents` with `- ` items (numbers
 * escaped `1\.`), a blockquote short version (`> **heading**`, one intro paragraph, `> - ` bullets),
 * then `## N. Heading` clauses of paragraphs and `- ` bullet lists, each list after a lead-in
 * paragraph. The Arabic files sit inside `<div dir="rtl" lang="ar">` … `</div>`.
 *
 * Anchors: the clause anchors the site used before v1.0 (so links to `/legal/terms#liability`
 * keep working); a heading not listed gets the slug of its English heading.
 */
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "..",
  "..",
  "..",
  "..",
  "..",
  "..",
  "..",
);
const CONTENT = join(ROOT, "apps/academorix/landing/src/constants/marketing/content");
export const OUT_EN = join(CONTENT, "docs/legal-v1.generated.ts");
export const OUT_AR = join(CONTENT, "ar/legal-v1.generated.ts");
export const SLUGS = ["terms", "privacy", "dpa"];

/** Every legal version in the repository, oldest first; the last is current (the site serves it). */
export const VERSIONS = ["1.0", "1.0.1", "1.0.2", "1.0.3", "1.0.4", "1.0.5", "1.0.6"];
/** The version the site serves: `LEGAL_VERSION` in `@academorix/domain` (the web tests pin the two equal). */
export const CURRENT = VERSIONS[VERSIONS.length - 1];
/** A version's folder: `apps/academorix/docs/src/internal/policies/legal/v<version>`. */
export const srcOf = (version) =>
  join(ROOT, "apps/academorix/docs/src/internal/policies/legal", `v${version}`);

/**
 * The SHA-256 of the two modules production served from an archived version, by version: v1.0 as
 * generated at commit 1867a1d118 (`docs/legal-v1.generated.ts`, `ar/legal-v1.generated.ts`), and
 * v1.0.1 as generated for the release that served it. The files are no longer written; `--check`
 * renders the version again and compares.
 */
export const ARCHIVED = {
  "1.0": {
    en: "7a5f15886275449a16bc95e394e9befcbe7097aba36db4f75a6a78a94bda068c",
    ar: "bfa1bcd2a3a08c66611e3feb8007ecae8959f2d19f8bd112e492043b84be4c79",
  },
  // v1.0.1 as the repository generated it for the release that served it (ACA-2547).
  "1.0.1": {
    en: "d36060ffacb1460923f5d8167bd718b06a1657f030a25fc45b0d3165b4143f5a",
    ar: "aaadd8cb84d9469dc85edb6b8a447f20d33a99f5b3f9a9dccc77baab5a4cd140",
  },
  // v1.0.2 as the repository generated it for the release that served it (ACA-2753).
  "1.0.2": {
    en: "410658124f78de90f2d76f7321745b1382ba3597efd03d302fda3ab51143eff4",
    ar: "ee509821c10d139672a8e8da1ac2cfb374281c590adaf379050b8dd21a5596a9",
  },
  // v1.0.3 as development generated it (ACA-3058, batch 34).
  "1.0.3": {
    en: "a9b825cf61ed235a5647793b5e39d7eee7ac7397973d732ae488ccc6c2d88951",
    ar: "a66cc28ed9e02dc2f0b87bad5037a536a143a4793d84dd44fdde378b56fb87c9",
  },
  // v1.0.4 as development generated it (ACA-3058, fc778ecf99).
  "1.0.4": {
    en: "4bfd3d17887721d44e4d80a73437a3658de21e5ab8323dfe0524daea3f5590ca",
    ar: "9da13ad476864a03fa1cef4ca201d35a6534b4b80ce45af7b1fe3e090722e1c9",
  },
  // v1.0.5 as the repository generated it (ACA-3137); a signed record never served (Hetzner pack D1).
  "1.0.5": {
    en: "3a564ab35558a54ef36425943890a2e7a337821ea524f62c9eb0147e1b1c5d2e",
    ar: "99184d454316117c02107eb0d34f7c98eb4dd359be858092a774e1f5c152c5fc",
  },
};

/**
 * The generated files' header, per version. v1.0's and v1.0.1's are the ones production served, word for word: they name
 * the paths of their day (frozen text, pinned by `ARCHIVED`), so a move must never rewrite them.
 */
const HEADERS = {
  "1.0": (what) =>
    `/**\n * GENERATED by tools/scripts/legal-v1.mjs from docs/legal/v1.0 (ACA-2108): ${what}.\n * Do not edit: the text is the owner-approved v1.0 (approved 23 Nov 2026). Edit the Markdown\n * (and SHA256SUMS) through a new legal version, then run \`node tools/scripts/legal-v1.mjs\`.\n */\n`,
  "1.0.1": (what) =>
    `/**\n * GENERATED by tools/scripts/legal-v1.mjs from docs/legal/v1.0.1 (ACA-2547): ${what}.\n * Do not edit: the text is v1.0.1, the owner-approved v1.0 with only the company's registered\n * name corrected (28 Nov 2026, a non-material correction). Edit the Markdown (and SHA256SUMS)\n * through a new legal version, then run \`node tools/scripts/legal-v1.mjs\`.\n */\n`,
  "1.0.2": (what) =>
    `/**\n * GENERATED by packages/academorix/cli/src/core/scripts/gen/legal-v1.script.mjs from apps/academorix/docs/src/internal/policies/legal/v1.0.2 (ACA-2753): ${what}.\n * Do not edit: the text is v1.0.2, v1.0.1 with the Terms' trial clause and the pilot agreement\n * naming (29 Nov 2026, a non-material change). Edit the Markdown (and SHA256SUMS) through a new\n * legal version, then run \`node packages/academorix/cli/src/core/scripts/gen/legal-v1.script.mjs\`.\n */\n`,
  "1.0.3": (what) =>
    `/**\n * GENERATED by packages/academorix/cli/src/core/scripts/gen/legal-v1.script.mjs from apps/academorix/docs/src/internal/policies/legal/v1.0.3 (ACA-3058): ${what}.\n * Do not edit: the text is v1.0.3, v1.0.2 with the AI route in the privacy notice and the DPA\n * (2 Dec 2026, a material change). Edit the Markdown (and SHA256SUMS) through a new legal version,\n * then run \`node packages/academorix/cli/src/core/scripts/gen/legal-v1.script.mjs\`.\n */\n`,
  "1.0.4": (what) =>
    `/**\n * GENERATED by packages/academorix/cli/src/core/scripts/gen/legal-v1.script.mjs from apps/academorix/docs/src/internal/policies/legal/v1.0.4 (ACA-3058): ${what}.\n * Do not edit: the text is v1.0.4, v1.0.3 with the brand written in Arabic script in the Arabic\n * privacy notice and DPA (3 Dec 2026, a non-material correction). Edit the Markdown (and SHA256SUMS)\n * through a new legal version, then run \`node packages/academorix/cli/src/core/scripts/gen/legal-v1.script.mjs\`.\n */\n`,
  "1.0.5": (what) =>
    `/**\n * GENERATED by packages/academorix/cli/src/core/scripts/gen/legal-v1.script.mjs from apps/academorix/docs/src/internal/policies/legal/v1.0.5 (ACA-3137): ${what}.\n * Do not edit: the text is v1.0.5, v1.0.4 with the owner-signed interim EU hosting paragraph (Milan,\n * Italy, for now; 3 Dec 2026, a material change). Edit the Markdown (and SHA256SUMS) through a new\n * legal version, then run \`node packages/academorix/cli/src/core/scripts/gen/legal-v1.script.mjs\`.\n */\n`,
  "1.0.6": (what) =>
    `/**\n * GENERATED by packages/academorix/cli/src/core/scripts/gen/legal-v1.script.mjs from apps/academorix/docs/src/internal/policies/legal/v1.0.6 (ACA-4070): ${what}.\n * Do not edit: the text is v1.0.6, v1.0.5 with the owner-signed Hetzner hosting (Helsinki,\n * Finland, for now; 9 Dec 2026, a material change). Edit the Markdown (and SHA256SUMS) through a new\n * legal version, then run \`node packages/academorix/cli/src/core/scripts/gen/legal-v1.script.mjs\`.\n */\n`,
};

/**
 * What the generated \`LegalV1Doc.version\` comment says a version line looks like, per version (v1.0
 * and v1.0.1 print the same comment production served, pinned by \`ARCHIVED\`).
 */
const VERSION_LINE = {
  "1.0": '"Version 1.0 · Effective 1 December 2026"',
  "1.0.1": '"Version 1.0 · Effective 1 December 2026"',
  "1.0.2":
    '"Version 1.0.2" for the terms (no effective date: a version is in effect from its release); "Version 1.0 · Effective 1 December 2026" for the privacy notice and the DPA',
  "1.0.3":
    '"Version 1.0.3" for the privacy notice and the DPA (no effective date: a version is in effect from its release); "Version 1.0.2" for the terms',
  "1.0.4":
    '"Version 1.0.3" for the privacy notice and the DPA (v1.0.4 keeps the v1.0.3 lines: a non-material correction); "Version 1.0.2" for the terms',
  "1.0.5":
    '"Version 1.0.5" for the terms, the privacy notice and the DPA (no effective date: a version is in effect from its release)',
  "1.0.6":
    '"Version 1.0.6" for the terms, the privacy notice and the DPA (no effective date: a version is in effect from its release)',
};

/** English clause heading → the anchor the pre-v1.0 pages used (docs/legal.ts before ACA-2108). */
const ANCHORS = {
  terms: {
    "About these terms": "about",
    "Accounts and eligibility": "accounts",
    "The Service and plans": "service",
    "Fees, billing and taxes": "fees",
    "Payments from families": "payments",
    "Acceptable use": "acceptable-use",
    "Children, guardians and safeguarding": "children",
    "Your data": "your-data",
    "AI features": "ai",
    "Intellectual property and third-party services": "ip",
    Confidentiality: "confidentiality",
    "Security and data location": "security",
    Suspension: "suspension",
    "Term and termination": "termination",
    "Warranties and disclaimers": "warranties",
    "Limitation of liability": "liability",
    Indemnities: "indemnities",
    "Changes to these terms": "changes",
    General: "general",
    "Governing law and disputes": "law",
    Contact: "contact",
  },
  privacy: {
    "Who we are and what this policy covers": "who-we-are",
    "Our two roles": "roles",
    "Personal data we collect as controller": "data-we-collect",
    "Personal data we process for academies": "academy-data",
    "How and why we use personal data": "purposes",
    "Children and guardians": "children",
    "Medical and safeguarding data": "special-category",
    "Who we share data with": "sharing",
    "Cookies and analytics": "cookies",
    "International transfers": "transfers",
    "How long we keep data": "retention",
    "How we protect data": "security",
    "Personal data breaches": "breaches",
    "Your rights and how to use them": "rights",
    Marketing: "marketing",
    "Automated decisions and AI": "automated-decisions",
    Contact: "contact",
    "Changes to this policy": "changes",
  },
  dpa: {
    "Parties and scope": "scope",
    "Roles and responsibilities": "roles",
    "Processing on instructions": "instructions",
    "Confidentiality of personnel": "confidentiality",
    Security: "security",
    "Children's data and special-category data": "children-special-category",
    "Sub-processors": "sub-processors",
    "Data location and international transfers": "transfers",
    "Assisting the Academy": "assistance",
    "Personal data breaches": "breaches",
    "Return and deletion": "deletion",
    "Information and audits": "audits",
    "Requests from authorities": "authority-requests",
    "Term, liability and precedence": "term-liability",
    "Annex A — Details of the processing": "annex-a",
    "Annex B — Security measures": "annex-b",
    "Annex C — Sub-processors": "annex-c",
    Contact: "contact",
  },
};

const slugify = (s) =>
  s
    .toLowerCase()
    .replace(/['’]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

/** Fails loudly: a source that does not fit the shape must never render half-parsed. */
function fail(file, line, why) {
  throw new Error(`legal-v1: ${file}${line ? `:${line}` : ""}: ${why}`);
}

/** Markdown inline syntax the renderer does not draw: refused, so nothing prints a stray `*`. */
const INLINE = /\*|`|\[|\]|<|>|\\|(^|\s)_|_(\s|$)/;
function plain(file, line, text) {
  if (INLINE.test(text)) fail(file, line, `inline Markdown is not supported: "${text}"`);
  return text;
}

/**
 * One `.md` → `{ title, version, prevails, summary, contentsLabel, contents, shortVersion, clauses }`.
 * Paragraphs are runs of non-blank lines joined by one space.
 */
export function parse(file, src) {
  let lines = src.replace(/\r\n/g, "\n").split("\n");
  const opener = lines.findIndex((l) => l.trim() !== "");
  if (lines[opener]?.trim() === '<div dir="rtl" lang="ar">') {
    const closer = lines.findLastIndex((l) => l.trim() !== "");
    if (lines[closer].trim() !== "</div>") fail(file, closer + 1, "the rtl <div> is not closed");
    lines = lines.map((l, i) => (i === opener || i === closer ? "" : l));
  }

  // Chunks: blank-line separated runs, with their first line number.
  const chunks = [];
  let cur = null;
  lines.forEach((raw, i) => {
    const l = raw.replace(/\s+$/, "");
    const quoteBlank = l === ">";
    if (l === "" || quoteBlank) {
      if (cur) chunks.push(cur);
      cur = null;
      if (quoteBlank) chunks.push({ line: i + 1, lines: [">"] });
      return;
    }
    if (!cur) cur = { line: i + 1, lines: [] };
    cur.lines.push(l);
  });
  if (cur) chunks.push(cur);

  const doc = { contents: [], clauses: [] };
  let i = 0;
  const next = () => chunks[i++];
  const expect = (re, why) => {
    const c = next();
    if (!c || c.lines.length !== 1 || !re.test(c.lines[0])) fail(file, c?.line, why);
    return { c, m: c.lines[0].match(re) };
  };
  const para = (c) => plain(file, c.line, c.lines.join(" "));

  doc.title = plain(file, 1, expect(/^# (.+)$/, "expected `# Title`").m[1]);
  {
    const { c, m } = expect(/^\*\*(.+)\*\*$/, "expected the bold version line");
    doc.version = plain(file, c.line, m[1]);
  }
  const intro = [];
  while (chunks[i] && !chunks[i].lines[0].startsWith("## ")) intro.push(next());
  if (intro.length !== 2) fail(file, intro[0]?.line, "expected two paragraphs: prevails, summary");
  doc.prevails = para(intro[0]);
  doc.summary = para(intro[1]);

  doc.contentsLabel = plain(file, 0, expect(/^## (.+)$/, "expected `## Contents`").m[1]);
  {
    const c = next();
    if (!c || !c.lines.every((l) => l.startsWith("- "))) fail(file, c?.line, "expected the list");
    doc.contents = c.lines.map((l) => plain(file, c.line, l.slice(2).replace(/^(\d+)\\\./, "$1.")));
  }

  // The short version: a blockquote.
  {
    const quote = [];
    while (chunks[i] && chunks[i].lines[0].startsWith(">")) quote.push(next());
    const items = quote
      .filter((c) => !(c.lines.length === 1 && c.lines[0] === ">"))
      .map((c) => ({
        line: c.line,
        lines: c.lines.map((l) => {
          if (!l.startsWith("> ")) fail(file, c.line, `a blockquote line must start "> ": ${l}`);
          return l.slice(2);
        }),
      }));
    const [head, introC, list, ...rest] = items;
    if (!head || !/^\*\*(.+)\*\*$/.test(head.lines[0]) || head.lines.length !== 1)
      fail(file, head?.line, "the short version starts with a bold heading");
    if (!introC || introC.lines[0].startsWith("- ")) fail(file, introC?.line, "expected an intro");
    if (!list || !list.lines.every((l) => l.startsWith("- ")))
      fail(file, list?.line, "expected the short version's bullets");
    if (rest.length) fail(file, rest[0].line, "the short version holds one intro and one list");
    doc.shortVersion = {
      heading: plain(file, head.line, head.lines[0].slice(2, -2)),
      intro: para(introC),
      bullets: list.lines.map((l) => plain(file, list.line, l.slice(2))),
    };
  }

  // Clauses.
  let n = 0;
  while (i < chunks.length) {
    const { c, m } = expect(/^## (\d+)\. (.+)$/, "expected `## N. Heading`");
    n += 1;
    if (Number(m[1]) !== n) fail(file, c.line, `clause ${m[1]} out of order (expected ${n})`);
    const clause = { number: n, heading: plain(file, c.line, m[2]), blocks: [] };
    let block = { paragraphs: [] };
    while (chunks[i] && !chunks[i].lines[0].startsWith("## ")) {
      const b = next();
      if (b.lines.every((l) => l.startsWith("- "))) {
        if (block.bullets || block.paragraphs.length === 0)
          fail(file, b.line, "a bullet list needs a lead-in paragraph");
        block.bullets = b.lines.map((l) => plain(file, b.line, l.slice(2)));
      } else if (b.lines.some((l) => /^(- |\d+\. |> |#)/.test(l))) {
        fail(file, b.line, "only paragraphs and `- ` lists are allowed in a clause");
      } else {
        if (block.bullets) {
          clause.blocks.push(block);
          block = { paragraphs: [] };
        }
        block.paragraphs.push(para(b));
      }
    }
    if (block.paragraphs.length === 0) fail(file, c.line, "an empty clause");
    clause.blocks.push(block);
    doc.clauses.push(clause);
  }

  // The contents list must be the short version plus every clause, in order.
  const toc = [doc.shortVersion.heading, ...doc.clauses.map((c) => `${c.number}. ${c.heading}`)];
  if (JSON.stringify(toc) !== JSON.stringify(doc.contents))
    fail(file, 0, `the contents list does not match the headings:\n${toc.join("\n")}`);
  return doc;
}

/** English document → the generated data (clauses numbered as the page shows them, with anchors). */
function english(slug, doc) {
  const anchors = ANCHORS[slug];
  return {
    title: doc.title,
    version: doc.version,
    prevails: doc.prevails,
    summary: doc.summary,
    contentsLabel: doc.contentsLabel,
    shortVersion: doc.shortVersion,
    clauses: doc.clauses.map((c) => ({
      anchor: anchors[c.heading] ?? slugify(c.heading),
      heading: `${c.number}. ${c.heading}`,
      blocks: c.blocks,
    })),
  };
}

/** English → Arabic for every string, paired by position; the two files must have one shape. */
function pairs(slug, en, ar) {
  const out = [];
  const where = `${slug}.ar.md`;
  const add = (e, a, at) => {
    if (typeof e !== "string" || typeof a !== "string") fail(where, 0, `${at}: shapes differ`);
    out.push([e, a]);
  };
  const list = (e = [], a = [], at) => {
    if (e.length !== a.length) fail(where, 0, `${at}: ${e.length} English vs ${a.length} Arabic`);
    e.forEach((x, k) => add(x, a[k], `${at}[${k}]`));
  };
  for (const k of ["title", "version", "prevails", "summary", "contentsLabel"])
    add(en[k], ar[k], k);
  add(en.shortVersion.heading, ar.shortVersion.heading, "shortVersion.heading");
  add(en.shortVersion.intro, ar.shortVersion.intro, "shortVersion.intro");
  list(en.shortVersion.bullets, ar.shortVersion.bullets, "shortVersion.bullets");
  if (en.clauses.length !== ar.clauses.length)
    fail(where, 0, `${en.clauses.length} English clauses vs ${ar.clauses.length} Arabic`);
  en.clauses.forEach((c, k) => {
    const a = ar.clauses[k];
    add(`${c.number}. ${c.heading}`, `${a.number}. ${a.heading}`, `clause ${c.number} heading`);
    if (c.blocks.length !== a.blocks.length) fail(where, 0, `clause ${c.number}: blocks differ`);
    c.blocks.forEach((b, j) => {
      list(b.paragraphs, a.blocks[j].paragraphs, `clause ${c.number} block ${j} paragraphs`);
      if (!!b.bullets !== !!a.blocks[j].bullets) fail(where, 0, `clause ${c.number}: lists differ`);
      if (b.bullets) list(b.bullets, a.blocks[j].bullets, `clause ${c.number} block ${j} bullets`);
    });
  });
  return out;
}

/** The SHA-256 of a text, hex. */
const sha256 = (text) => createHash("sha256").update(text).digest("hex");

/**
 * A version's folder checked against its own SHA256SUMS: every listed file has its hash, and the
 * six documents are listed (an unlisted document would be text nobody approved).
 */
export function verifySums(version) {
  const src = srcOf(version);
  const sums = readFileSync(join(src, "SHA256SUMS"), "utf8")
    .trim()
    .split("\n")
    .map((l) => l.match(/^([0-9a-f]{64}) {2}(.+)$/))
    .filter(Boolean);
  for (const [, hash, name] of sums)
    if (sha256(readFileSync(join(src, name))) !== hash)
      fail(`v${version}/${name}`, 0, "does not match SHA256SUMS (the approved text was edited)");
  const listed = new Set(sums.map(([, , name]) => name));
  for (const slug of SLUGS)
    for (const lang of ["en", "ar"])
      if (!listed.has(`${slug}.${lang}.md`))
        fail(`v${version}/SHA256SUMS`, 0, `${slug}.${lang}.md is not listed`);
}

/**
 * The two generated files' text for a version, from its sources (pure: used by `--check` and by the
 * tests). Defaults to the current version, the one the site serves.
 */
export function render(version = CURRENT) {
  const head = HEADERS[version];
  if (!head) fail(`v${version}`, 0, `not a legal version (${VERSIONS.join(", ")})`);
  verifySums(version);
  const src = srcOf(version);
  const docs = {};
  const strings = new Map();
  for (const slug of SLUGS) {
    const en = parse(`${slug}.en.md`, readFileSync(join(src, `${slug}.en.md`), "utf8"));
    const ar = parse(`${slug}.ar.md`, readFileSync(join(src, `${slug}.ar.md`), "utf8"));
    docs[slug] = english(slug, en);
    for (const [e, a] of pairs(slug, en, ar)) {
      const prev = strings.get(e);
      if (prev !== undefined && prev !== a)
        fail(`${slug}.ar.md`, 0, `"${e}" is translated two ways:\n  ${prev}\n  ${a}`);
      strings.set(e, a);
    }
  }
  const en =
    head("the English terms, privacy policy and DPA") +
    `export interface LegalV1Block {\n  paragraphs: string[];\n  bullets?: string[];\n}\n\n` +
    `export interface LegalV1Clause {\n  anchor: string;\n  /** Numbered as the page shows it ("12. Security and data location"). */\n  heading: string;\n  blocks: LegalV1Block[];\n}\n\n` +
    `export interface LegalV1Doc {\n  title: string;\n  /** ${VERSION_LINE[version]}. */\n  version: string;\n  /** "If a translation differs from the English version, the English version prevails." */\n  prevails: string;\n  summary: string;\n  contentsLabel: string;\n  shortVersion: { heading: string; intro: string; bullets: string[] };\n  clauses: LegalV1Clause[];\n}\n\n` +
    `export const LEGAL_V1: Record<${SLUGS.map((s) => `"${s}"`).join(" | ")}, LegalV1Doc> = ${JSON.stringify(docs, null, 2)};\n`;
  const ar =
    head("English → Arabic for every string of those three documents") +
    `export const LEGAL_V1_STRINGS: Readonly<Record<string, string>> = ${JSON.stringify(Object.fromEntries(strings), null, 2)};\n`;
  return { [OUT_EN]: en, [OUT_AR]: ar, docs, strings };
}

/**
 * Every version checked, as problems (empty = all good): each folder matches its SHA256SUMS, the
 * current version's generated files are current, and each archived version still renders to the
 * modules production served from it (`ARCHIVED`).
 */
export function check() {
  const problems = [];
  for (const version of VERSIONS) {
    let out;
    try {
      out = render(version);
    } catch (e) {
      problems.push(e instanceof Error ? e.message : String(e));
      continue;
    }
    if (version === CURRENT) {
      for (const f of [OUT_EN, OUT_AR]) {
        let now = null;
        try {
          now = readFileSync(f, "utf8");
        } catch {
          now = null;
        }
        if (now !== out[f])
          problems.push(
            `legal-v1: stale, run node packages/academorix/cli/bin/academorix.mjs gen legal: ${f.slice(ROOT.length + 1)}`,
          );
      }
    } else {
      const pin = ARCHIVED[version];
      if (!pin) problems.push(`legal-v1: v${version} is archived but ARCHIVED has no pin`);
      else {
        if (sha256(out[OUT_EN]) !== pin.en)
          problems.push(
            `legal-v1: v${version} no longer renders to the English module production served`,
          );
        if (sha256(out[OUT_AR]) !== pin.ar)
          problems.push(
            `legal-v1: v${version} no longer renders to the Arabic module production served`,
          );
      }
    }
  }
  return problems;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const files = [OUT_EN, OUT_AR];
  if (process.argv.includes("--check")) {
    const problems = check();
    if (problems.length) {
      for (const p of problems) console.error(p);
      process.exit(1);
    }
    console.log(
      `legal-v1: ${VERSIONS.map((v) => `v${v}`).join(", ")} match their SHA256SUMS; v${CURRENT}'s ${files.length} generated files current; archived ${Object.keys(
        ARCHIVED,
      )
        .map((v) => `v${v}`)
        .join(", ")} renders to the modules production served.`,
    );
  } else {
    const out = render();
    for (const f of files) writeFileSync(f, out[f]);
    console.log(
      `legal-v1: wrote ${files.map((f) => f.slice(ROOT.length + 1)).join(", ")} from v${CURRENT}`,
    );
  }
}
