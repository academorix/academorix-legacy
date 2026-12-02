/**
 * The legal text we serve as lines of plain text, for the tests that hold the legal pages to the
 * approved Markdown of the current version, `apps/academorix/docs/src/internal/policies/legal/v<CURRENT>/` (v1.0.2;
 * `legal-v1.test.mjs`, `legal-pages-pinned.test.mjs`): the `.md` with its Markdown syntax stripped,
 * and a rendered legal document read the same way.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { CURRENT } from "../../../../packages/academorix/cli/src/core/scripts/gen/legal-v1.script.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "..");

/**
 * The approved Markdown of a document (`slug` terms / privacy / dpa, `lang` en / ar) in `version`,
 * by default the one the site serves.
 */
export const md = (slug, lang, version = CURRENT) =>
  readFileSync(
    resolve(
      ROOT,
      `apps/academorix/docs/src/internal/policies/legal/v${version}/${slug}.${lang}.md`,
    ),
    "utf8",
  );

/** The `.md` as lines of plain text: no rtl div, no `#`, `**`, `>`, list dashes or `\.`, no contents list. */
export function mdLines(src) {
  const lines = src
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l !== '<div dir="rtl" lang="ar">' && l !== "</div>");
  const out = [];
  let contents = false;
  let headings = 0;
  for (const raw of lines) {
    let l = raw;
    if (l.startsWith("## ")) {
      headings += 1;
      contents = headings === 1; // the first `##` is the contents list
      if (contents) continue;
    }
    if (contents) {
      if (l === "" || l.startsWith("- ")) continue;
      contents = false;
    }
    l = l
      .replace(/^#+ /, "")
      .replace(/^>\s?/, "")
      .replace(/^- /, "")
      .replace(/\*\*/g, "")
      .replace(/^(\d+)\\\./, "$1.")
      .replace(/\s+/g, " ")
      .trim();
    if (l) out.push(l);
  }
  return out;
}

/** The `.md`'s contents list, numbers unescaped. */
export function mdContents(src) {
  const lines = src.split("\n").map((l) => l.trim());
  const start = lines.findIndex((l) => l.startsWith("## "));
  const out = [];
  for (const l of lines.slice(start + 1)) {
    if (l.startsWith("- ")) out.push(l.slice(2).replace(/^(\d+)\\\./, "$1."));
    else if (out.length && l !== "") break;
  }
  return out;
}

/** A rendered legal document as lines: title, the version block, the summary, then every block. */
export function docLines(doc) {
  const [hero, prose] = doc.sections;
  assert.equal(hero._type, "hero");
  assert.equal(prose._type, "prose");
  const blockLines = (b) => [b.heading, ...b.paragraphs, ...(b.bullets ?? [])].filter(Boolean);
  const [version, ...rest] = prose.blocks;
  return [hero.title, ...blockLines(version), hero.body, ...rest.flatMap(blockLines)].map((l) =>
    l.replace(/\s+/g, " ").trim(),
  );
}

/** A rendered legal document's contents list: the headings of its anchored blocks. */
export const toc = (doc) =>
  doc.sections[1].blocks.filter((b) => b.anchor && b.heading).map((b) => b.heading);
