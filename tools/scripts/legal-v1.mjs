#!/usr/bin/env node
/**
 * Legal documents v1.x (ACA-2108, ACA-2547): turns the Markdown of a legal version in
 * `docs/legal/v<version>/` (terms, privacy, DPA; English and Arabic) into the data the landing
 * renders, so the site never parses Markdown at runtime and the text on the page is the approved
 * text, byte for byte.
 *
 *   node tools/scripts/legal-v1.mjs           # writes the two generated files (the current version)
 *   node tools/scripts/legal-v1.mjs --check   # fails when a source of any version changed
 *                                             # (SHA256SUMS), a generated file is stale, or a frozen
 *                                             # version no longer renders what production served
 *                                             # (run by the web tests, and on every train by
 *                                             # tools/scripts/full-checks.sh as `pnpm legal:check`)
 *
 * Versions (`VERSIONS`, oldest first; the last is `CURRENT`, the only one the site serves):
 * - 1.0: the owner-approved text production served (approved 23 Nov 2026), frozen in
 *   `docs/legal/v1.0/` as the record of what academies accepted. Its modules are not committed (the
 *   site serves v1.0.1); `--check` proves its render is still byte for byte the two modules
 *   production shipped at 1867a1d118 (`FROZEN`).
 * - 1.0.1: v1.0 with only the company's registered name corrected to Figentra Technologies FZ-LLC
 *   (owner, 28 Nov 2026, ACA-2547; a non-material correction, `docs/legal/v1.0.1/CHANGES.md`).
 *
 * Writes (from `CURRENT`):
 * - `apps/web/lib/marketing/content/docs/legal-v1.generated.ts`: the three English documents
 *   (title, version line, "English prevails" line, summary, the short version, numbered clauses
 *   with their anchors), read by `docs/legal.ts`;
 * - `apps/web/lib/marketing/content/ar/legal-v1.generated.ts`: English → Arabic for every string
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
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
/** The legal versions in the repository, oldest first. */
export const VERSIONS = ["1.0", "1.0.1"];
/** The version the site serves (and an academy accepts now): the last of `VERSIONS`. */
export const CURRENT = VERSIONS[VERSIONS.length - 1];
/** A version's folder of approved Markdown and its SHA256SUMS. */
export const srcOf = (version) => join(ROOT, `docs/legal/v${version}`);
/**
 * Frozen versions: never served again, so their modules are not committed. Each still renders, byte
 * for byte, the two modules production shipped (SHA-256 of each file at `commit`).
 */
export const FROZEN = {
  "1.0": {
    commit: "1867a1d118",
    en: "7a5f15886275449a16bc95e394e9befcbe7097aba36db4f75a6a78a94bda068c",
    ar: "bfa1bcd2a3a08c66611e3feb8007ecae8959f2d19f8bd112e492043b84be4c79",
  },
};
const CONTENT = join(ROOT, "apps/web/lib/marketing/content");
export const OUT_EN = join(CONTENT, "docs/legal-v1.generated.ts");
export const OUT_AR = join(CONTENT, "ar/legal-v1.generated.ts");
export const SLUGS = ["terms", "privacy", "dpa"];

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

/** The comment that opens a version's generated files (v1.0's exactly as production shipped it). */
function header(version, what) {
  if (version === "1.0")
    return `/**\n * GENERATED by tools/scripts/legal-v1.mjs from docs/legal/v1.0 (ACA-2108): ${what}.\n * Do not edit: the text is the owner-approved v1.0 (approved 23 Nov 2026). Edit the Markdown\n * (and SHA256SUMS) through a new legal version, then run \`node tools/scripts/legal-v1.mjs\`.\n */\n`;
  return `/**\n * GENERATED by tools/scripts/legal-v1.mjs from docs/legal/v${version} (ACA-2108, ACA-2547): ${what}.\n * Do not edit: the text is v${version}, the owner-approved v1.0 (approved 23 Nov 2026) with the\n * company's registered name corrected (28 Nov 2026). Edit the Markdown (and SHA256SUMS) through a\n * new legal version, then run \`node tools/scripts/legal-v1.mjs\`.\n */\n`;
}

/**
 * A version's SHA256SUMS, each listed file checked against its hash: `[[hash, name], …]`. `src` is
 * the folder to read (default: the version's own; the tests pass a copy).
 */
export function checkSums(version, src = srcOf(version)) {
  const sums = readFileSync(join(src, "SHA256SUMS"), "utf8")
    .trim()
    .split("\n")
    .map((l) => l.match(/^([0-9a-f]{64}) {2}(.+)$/))
    .filter(Boolean);
  if (sums.length === 0) fail(`v${version}/SHA256SUMS`, 0, "lists no file");
  for (const [, hash, name] of sums) {
    const got = createHash("sha256")
      .update(readFileSync(join(src, name)))
      .digest("hex");
    if (got !== hash)
      fail(`v${version}/${name}`, 0, "does not match SHA256SUMS (the approved text was edited)");
  }
  return sums.map(([, hash, name]) => [hash, name]);
}

/**
 * The two generated files' text for a version (default: the one the site serves), from its sources
 * in `src` (default: the version's own folder; the tests pass a copy) (pure: used by `--check` and
 * by the tests).
 */
export function render(version = CURRENT, src = srcOf(version)) {
  if (!VERSIONS.includes(version)) throw new Error(`legal-v1: unknown version ${version}`);
  checkSums(version, src);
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
  const head = (what) => header(version, what);
  const en =
    head("the English terms, privacy policy and DPA") +
    `export interface LegalV1Block {\n  paragraphs: string[];\n  bullets?: string[];\n}\n\n` +
    `export interface LegalV1Clause {\n  anchor: string;\n  /** Numbered as the page shows it ("12. Security and data location"). */\n  heading: string;\n  blocks: LegalV1Block[];\n}\n\n` +
    `export interface LegalV1Doc {\n  title: string;\n  /** "Version 1.0 · Effective 1 December 2026". */\n  version: string;\n  /** "If a translation differs from the English version, the English version prevails." */\n  prevails: string;\n  summary: string;\n  contentsLabel: string;\n  shortVersion: { heading: string; intro: string; bullets: string[] };\n  clauses: LegalV1Clause[];\n}\n\n` +
    `export const LEGAL_V1: Record<${SLUGS.map((s) => `"${s}"`).join(" | ")}, LegalV1Doc> = ${JSON.stringify(docs, null, 2)};\n`;
  const ar =
    head("English → Arabic for every string of those three documents") +
    `export const LEGAL_V1_STRINGS: Readonly<Record<string, string>> = ${JSON.stringify(Object.fromEntries(strings), null, 2)};\n`;
  return { [OUT_EN]: en, [OUT_AR]: ar, docs, strings };
}

/** The SHA-256 of a text, as hex. */
const sha256 = (text) => createHash("sha256").update(text).digest("hex");

/** Every problem `--check` reports, empty when all is well (pure: the tests call it too). */
export function problems() {
  const out = [];
  const current = render(CURRENT);
  for (const f of [OUT_EN, OUT_AR]) {
    const text = existsSync(f) ? readFileSync(f, "utf8") : null;
    if (text !== current[f])
      out.push(`stale, run node tools/scripts/legal-v1.mjs: ${f.slice(ROOT.length + 1)}`);
  }
  for (const version of VERSIONS) {
    if (version === CURRENT) continue;
    const frozen = FROZEN[version];
    if (!frozen) {
      out.push(`v${version} is neither current nor frozen (FROZEN names production's modules)`);
      continue;
    }
    const r = render(version);
    if (sha256(r[OUT_EN]) !== frozen.en)
      out.push(`v${version}: the English module no longer renders as production served it`);
    if (sha256(r[OUT_AR]) !== frozen.ar)
      out.push(`v${version}: the Arabic module no longer renders as production served it`);
  }
  return out;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv.includes("--check")) {
    const found = problems();
    if (found.length) {
      for (const p of found) console.error(`legal-v1: ${p}`);
      process.exit(1);
    }
    console.log(
      `legal-v1: ${VERSIONS.map((v) => `v${v}`).join(", ")} sources match their SHA256SUMS; ` +
        `v${CURRENT} generated files current; ` +
        `${Object.entries(FROZEN)
          .map(([v, f]) => `v${v} renders as production served it at ${f.commit}`)
          .join("; ")}.`,
    );
  } else {
    const out = render(CURRENT);
    for (const f of [OUT_EN, OUT_AR]) writeFileSync(f, out[f]);
    console.log(
      `legal-v1: wrote v${CURRENT} to ${[OUT_EN, OUT_AR].map((f) => f.slice(ROOT.length + 1)).join(", ")}`,
    );
  }
}
