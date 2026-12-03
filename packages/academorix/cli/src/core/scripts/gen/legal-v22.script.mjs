#!/usr/bin/env node
/**
 * Legal documents v2.2 (Legal & Compliance Framework v2.2, team approvals confirmed 27 Nov 2026), as
 * corrected by v2.2.1 (2 Dec 2026, ACA-3058: the AI route, Amazon Bedrock in Sweden): turns the public
 * texts in `apps/academorix/docs/src/internal/policies/legal/v2.2.1/*.en.md` into the data the landing renders, so the
 * site never parses Markdown at runtime and the text on the page is the approved text, byte for
 * byte. Same contract as `legal-v1.mjs` (SHA256SUMS-pinned sources, a `--check` the web tests run).
 *
 *   node packages/academorix/cli/bin/academorix.mjs gen legal-v22           # writes the generated file
 *   node packages/academorix/cli/bin/academorix.mjs gen legal-v22 --check   # fails when a source changed (SHA256SUMS) or the
 *                                              # generated file is stale (run by the web tests)
 *
 * Writes `apps/academorix/landing/src/constants/marketing/content/docs/legal-v22.generated.ts`: the nine English texts
 * (title, version, summary, contents label, sections with their anchors), read by `docs/legal.ts`,
 * which fills the `{{company}}` and `{{legalContact}}` settings (`TOKENS`) when it builds a page.
 * The record holds no Arabic: every other language shows the English text with the
 * translation-pending notice (English prevails).
 *
 * v2.2 is NOT served until the owner flips the server-side setting `legal.version`
 * (`apps/academorix/landing/src/constants/marketing/content/legal-version.constant.ts`); its effective date is the setting
 * `legal.effectiveDate`, unset until the owner names it, so the version line is built by the site,
 * not written here.
 *
 * Only `<slug>.en.md` of `SLUGS` is read: the private approval record they were taken from is kept
 * in the private legal store, not in the repository, and is never read, generated or served
 * (`apps/academorix/landing/scripts/__tests__/legal-record-private.test.mjs`).
 *
 * The Markdown shape it accepts (and refuses anything else): `# Title`, `**Version 2.2.1**`, one
 * summary paragraph (a sentence of the text itself), `## Contents` with `- ` items (numbers escaped
 * `1\.`), then `## Heading` sections (numbered `## N. Heading` in order, or unnumbered) of
 * paragraphs and `- ` lists. A list may open a section (a table of the record, one row a line).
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
/** The text version: v2.2 as corrected by v2.2.1 (ACA-3058); the approved v2.2 folder stays a frozen record. */
export const VERSION = "2.2.1";
export const SRC = join(ROOT, `apps/academorix/docs/src/internal/policies/legal/v${VERSION}`);
export const OUT = join(
  ROOT,
  "apps/academorix/landing/src/constants/marketing/content/docs/legal-v22.generated.ts",
);
/** The nine public texts, at the routes of the record's Version Control Register. */
export const SLUGS = [
  "terms",
  "end-user-terms",
  "privacy",
  "dpa",
  "cookies",
  "delete-account",
  "child-safety",
  "responsible-ai",
  "trust",
];

/** Section heading → the anchor the v1.0 pages used for the same subject (links keep working). */
const ANCHORS = {
  terms: {
    "Fees, billing and taxes": "fees",
    "Acceptable use": "acceptable-use",
    "AI features": "ai",
    Confidentiality: "confidentiality",
    "Security and data location": "security",
    Suspension: "suspension",
    Liability: "liability",
    Changes: "changes",
    General: "general",
    "Governing law and disputes": "law",
    Contact: "contact",
  },
  privacy: {
    "International transfers": "transfers",
    "Retention and deletion": "retention",
    "Security and incidents": "security",
    "Your rights and choices": "rights",
  },
  dpa: {
    "Sub-processors": "sub-processors",
    "International transfers": "transfers",
    "Breach notification": "breaches",
    "Annex A — Processing details": "annex-a",
    "Annex B — Technical and organizational measures": "annex-b",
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

function fail(file, line, why) {
  throw new Error(`legal-v22: ${file}${line ? `:${line}` : ""}: ${why}`);
}

/**
 * The settings a text names, written as `{{token}}` and filled by the site (`docs/legal.ts`): the
 * company's name from `@academorix/domain` `COMPANY_FACTS.legalName` (the company-name rule's
 * `COMPANY_NAME`, ACA-2113) and the legal and privacy contact from `LEGAL_CONTACT_EMAIL` beside it.
 * A text never writes either as a literal, so a change of entity or mailbox is made once, there.
 */
export const TOKENS = ["company", "legalContact"];
const TOKEN = /\{\{([^{}]*)\}\}/g;
/** A literal the texts take from a setting instead: the company's name, a mailbox of ours. */
// The stem is joined from its words so this guard never spells the name as a literal itself (the
// company-name rule reads this file: only the registered legal name may appear in full).
const LITERAL = new RegExp(
  [["Figentra", "Technologies"].join(" "), String.raw`@academorix\.com\b`].join("|"),
  "i",
);

/** Markdown the renderer does not draw (bold, code, HTML, escapes): refused. */
const INLINE = /\*\*|`|<|>|\\/;
function plain(file, line, text) {
  if (INLINE.test(text)) fail(file, line, `inline Markdown is not supported: "${text}"`);
  if (LITERAL.test(text))
    fail(file, line, `write {{company}} / {{legalContact}}, never the literal: "${text}"`);
  for (const [, name] of text.matchAll(TOKEN))
    if (!TOKENS.includes(name)) fail(file, line, `unknown setting {{${name}}}: "${text}"`);
  if (/\{\{|\}\}/.test(text.replace(TOKEN, "")))
    fail(file, line, `a broken {{setting}}: "${text}"`);
  return text;
}

/** One `.md` → `{ title, summary, contentsLabel, contents, sections }`. */
export function parse(file, src) {
  const lines = src.replace(/\r\n/g, "\n").split("\n");
  const chunks = [];
  let cur = null;
  lines.forEach((raw, i) => {
    const l = raw.replace(/\s+$/, "");
    if (l === "") {
      if (cur) chunks.push(cur);
      cur = null;
      return;
    }
    if (!cur) cur = { line: i + 1, lines: [] };
    cur.lines.push(l);
  });
  if (cur) chunks.push(cur);

  let i = 0;
  const next = () => chunks[i++];
  const one = (re, why) => {
    const c = next();
    if (!c || c.lines.length !== 1 || !re.test(c.lines[0])) fail(file, c?.line, why);
    return { c, m: c.lines[0].match(re) };
  };
  const para = (c) => plain(file, c.line, c.lines.join(" "));

  const doc = { sections: [] };
  doc.title = plain(file, 1, one(/^# (.+)$/, "expected `# Title`").m[1]);
  one(
    new RegExp(`^\\*\\*Version ${VERSION.replaceAll(".", "\\.")}\\*\\*$`),
    "expected the version line",
  );
  {
    const c = next();
    if (!c || c.lines[0].startsWith("#") || c.lines[0].startsWith("- "))
      fail(file, c?.line, "expected the summary paragraph");
    doc.summary = para(c);
  }
  doc.contentsLabel = plain(file, 0, one(/^## (Contents)$/, "expected `## Contents`").m[1]);
  {
    const c = next();
    if (!c || !c.lines.every((l) => l.startsWith("- "))) fail(file, c?.line, "expected the list");
    doc.contents = c.lines.map((l) => l.slice(2).replace(/^(\d+)\\\./, "$1."));
  }

  let n = 0;
  while (i < chunks.length) {
    const { c, m } = one(/^## (.+)$/, "expected `## Heading`");
    const heading = plain(file, c.line, m[1]);
    const num = heading.match(/^(\d+)\. /);
    if (num) {
      n += 1;
      if (Number(num[1]) !== n)
        fail(file, c.line, `section ${num[1]} out of order (expected ${n})`);
    }
    const section = { heading, blocks: [] };
    let block = { paragraphs: [] };
    while (chunks[i] && !chunks[i].lines[0].startsWith("## ")) {
      const b = next();
      if (b.lines.every((l) => l.startsWith("- "))) {
        if (block.bullets) fail(file, b.line, "two lists in a row");
        block.bullets = b.lines.map((l) => plain(file, b.line, l.slice(2)));
      } else if (b.lines.some((l) => /^(- |\d+\. |> |#)/.test(l))) {
        fail(file, b.line, "only paragraphs and `- ` lists are allowed in a section");
      } else {
        if (block.bullets) {
          section.blocks.push(block);
          block = { paragraphs: [] };
        }
        block.paragraphs.push(para(b));
      }
    }
    if (block.paragraphs.length === 0 && !block.bullets) fail(file, c.line, "an empty section");
    section.blocks.push(block);
    doc.sections.push(section);
  }

  const toc = doc.sections.map((s) => s.heading);
  if (JSON.stringify(toc) !== JSON.stringify(doc.contents))
    fail(file, 0, `the contents list does not match the headings:\n${toc.join("\n")}`);
  const text = doc.sections.flatMap((s) =>
    s.blocks.flatMap((b) => [...b.paragraphs, ...(b.bullets ?? [])]),
  );
  if (!text.some((t) => t.includes(doc.summary)))
    fail(file, 0, "the summary must be a sentence of the text itself (the record's wording)");
  return doc;
}

/** A parsed document → the generated data (anchors added). */
function english(slug, doc) {
  const anchors = ANCHORS[slug] ?? {};
  return {
    title: doc.title,
    summary: doc.summary,
    contentsLabel: doc.contentsLabel,
    sections: doc.sections.map((s) => {
      const bare = s.heading.replace(/^\d+\. /, "");
      return { anchor: anchors[bare] ?? slugify(bare), heading: s.heading, blocks: s.blocks };
    }),
  };
}

/** The generated file's text, from the sources (pure: used by `--check` and by the tests). */
export function render() {
  const sums = readFileSync(join(SRC, "SHA256SUMS"), "utf8")
    .trim()
    .split("\n")
    .map((l) => l.match(/^([0-9a-f]{64}) {2}(.+)$/))
    .filter(Boolean);
  const listed = new Set(sums.map(([, , name]) => name));
  for (const slug of SLUGS)
    if (!listed.has(`${slug}.en.md`)) fail(`${slug}.en.md`, 0, "is not listed in SHA256SUMS");
  for (const [, hash, name] of sums) {
    const got = createHash("sha256")
      .update(readFileSync(join(SRC, name)))
      .digest("hex");
    if (got !== hash) fail(name, 0, "does not match SHA256SUMS (the approved text was edited)");
  }
  const docs = {};
  for (const slug of SLUGS)
    docs[slug] = english(
      slug,
      parse(`${slug}.en.md`, readFileSync(join(SRC, `${slug}.en.md`), "utf8")),
    );
  const text =
    `/**\n * GENERATED by packages/academorix/cli/src/core/scripts/gen/legal-v22.script.mjs from apps/academorix/docs/src/internal/policies/legal/v${VERSION} (Legal Framework v2.2).\n` +
    ` * Do not edit: the text is the approved v2.2 public wording (team approvals confirmed 27 Nov 2026), as\n` +
    ` * corrected by v2.2.1 (2 Dec 2026, ACA-3058: the AI route).\n` +
    ` * NOT served until the owner flips \`legal.version\` (../legal-version.ts). Edit the Markdown (and\n` +
    ` * SHA256SUMS) through a new legal version, then run \`node packages/academorix/cli/src/core/scripts/gen/legal-v22.script.mjs\`.\n */\n` +
    `export interface LegalV22Block {\n  paragraphs: string[];\n  bullets?: string[];\n}\n\n` +
    `export interface LegalV22Section {\n  anchor: string;\n  /** As the page shows it ("12. Security and data location", "Annex A — Processing details"). */\n  heading: string;\n  blocks: LegalV22Block[];\n}\n\n` +
    `export interface LegalV22Doc {\n  title: string;\n  /** A sentence of the text itself: the hero and the page description. */\n  summary: string;\n  contentsLabel: string;\n  sections: LegalV22Section[];\n}\n\n` +
    `export type LegalV22Slug = ${SLUGS.map((s) => `"${s}"`).join(" | ")};\n\n` +
    `export const LEGAL_V22_VERSION = "${VERSION}";\n\n` +
    `export const LEGAL_V22: Record<LegalV22Slug, LegalV22Doc> = ${JSON.stringify(docs, null, 2)};\n`;
  return { text, docs };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { text } = render();
  if (process.argv.includes("--check")) {
    let current = "";
    try {
      current = readFileSync(OUT, "utf8");
    } catch {}
    if (current !== text) {
      console.error(
        `legal-v22: stale, run node packages/academorix/cli/bin/academorix.mjs gen legal-v22: ${OUT}`,
      );
      process.exit(1);
    }
    console.log("legal-v22: sources match SHA256SUMS; the generated file is current.");
  } else {
    writeFileSync(OUT, text);
    console.log(`legal-v22: wrote ${OUT.slice(ROOT.length + 1)}`);
  }
}
