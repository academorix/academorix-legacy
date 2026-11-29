#!/usr/bin/env node
/* oxlint-disable no-console -- a command-line generator, it reports to the terminal */
// Builds the native Arabic review sheet for ACA-124 (row 9.11) from the real source files:
//   docs/policies/legal/testimonial-consent.en.md + .ar.md   (blocks paired by their `<!-- key: … -->` marker)
//   docs/history/reviews/testimonials/request-message.md    (English and Arabic blocks in one file)
// and the glossary docs/standards/arabic-glossary.md (hints).
//
// Run from the repository root:   node docs/history/reviews/testimonials/make.mjs
// Check only (CI or before a commit):  node docs/history/reviews/testimonials/make.mjs --check
//
// Output: docs/history/reviews/testimonials/arabic-review.csv
// Columns: key, English, current translation, screen/context, glossary hint, OK/Fix
// The OK/Fix column is left empty for the reviewer. Re-running keeps nothing the reviewer typed:
// copy the sheet before you regenerate it.
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "../../../..");
const read = (p) => readFileSync(join(root, p), "utf8");

/** Splits a Markdown file into { key → text } at each `<!-- key: x -->` marker. */
function blocks(md) {
  const out = new Map();
  const parts = md.split(/<!-- key: ([a-z0-9-]+) -->/);
  for (let i = 1; i < parts.length; i += 2) {
    let text = parts[i + 1];
    // A block ends where a language wrapper or the trailing notes start.
    for (const stop of ["<div", "</div>", "\n## After a yes"]) {
      const at = text.indexOf(stop);
      if (at >= 0) text = text.slice(0, at);
    }
    out.set(parts[i], text.trim());
  }
  return out;
}

/** The glossary rows: [English, Arabic] pairs from the first table of arabic-glossary.md. */
function glossary() {
  const rows = [];
  for (const line of read("docs/standards/arabic-glossary.md").split("\n")) {
    const cells = line.split("|").map((c) => c.trim());
    if (cells.length < 4 || !cells[1] || cells[1] === "English" || cells[1].startsWith("---"))
      continue;
    rows.push([cells[1].replace(/\s*\(.*\)$/, ""), cells[2]]);
  }
  return rows;
}

const GLOSSARY = glossary();
const hint = (en) => {
  const hits = GLOSSARY.filter(([term]) =>
    new RegExp(`\\b${term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`, "i").test(en),
  ).map(([term, ar]) => `${term} → ${ar}`);
  if (/Academorix/.test(en) && !hits.some((h) => h.startsWith("Academorix")))
    hits.push("Academorix → Academorix (Latin script)");
  if (/academ(y|ies)/i.test(en))
    hits.push("academy → أكاديمية (as on the landing: الأكاديميات المؤسسة)");
  if (/child/i.test(en)) hits.push("child → طفل");
  return hits.join("; ");
};

const CONTEXT = {
  "c00-title": "Consent form: title (signed copy)",
  "c01-intro": "Consent form: opening paragraph",
  "c02-academy": "Consent form: section 1, academy details table",
  "c03-person": "Consent form: section 2, the person quoted (18+)",
  "c04-what": "Consent form: section 3, tick boxes for each use",
  "c05-quote": "Consent form: the approved quote box",
  "c06-where": "Consent form: section 4, tick boxes for each place",
  "c07-children": "Consent form: section 5, no child is ever shown",
  "c08-honest": "Consent form: section 6, honest use, Founding Academy wording",
  "c09-period": "Consent form: section 7, duration (counsel open question)",
  "c10-withdraw": "Consent form: section 8, withdrawal and removal time",
  "c11-data": "Consent form: section 9, personal data and retention",
  "c12-pilot": "Consent form: section 10, link to Pilot Agreement clause 7",
  "c13-sign": "Consent form: section 11, signature table",
  "c14-free": "Consent form: no payment for a testimonial",
  "m01-whatsapp-en": "WhatsApp request, sent by a named person to the academy owner",
  "m02-email-subject-en": "Email request: subject line",
  "m03-email-body-en": "Email request: body, with the consent form attached",
};
// Arabic blocks of the message file → their English source key.
const MESSAGE_PAIRS = {
  "m01-whatsapp-en": "m04-whatsapp-ar",
  "m02-email-subject-en": "m05-email-subject-ar",
  "m03-email-body-en": "m06-email-body-ar",
};

const csv = (v) => `"${String(v).replace(/"/g, '""')}"`;
const rows = [
  ["key", "English", "current translation", "screen/context", "glossary hint", "OK/Fix"],
];

const formEn = blocks(read("docs/policies/legal/testimonial-consent.en.md"));
const formAr = blocks(read("docs/policies/legal/testimonial-consent.ar.md"));
for (const [key, en] of formEn) {
  if (!formAr.has(key)) throw new Error(`Arabic consent form has no block ${key}`);
  rows.push([key, en, formAr.get(key), CONTEXT[key] ?? "", hint(en), ""]);
}
for (const key of formAr.keys())
  if (!formEn.has(key)) throw new Error(`Arabic block ${key} has no English source`);

const msg = blocks(read("docs/history/reviews/testimonials/request-message.md"));
for (const [enKey, arKey] of Object.entries(MESSAGE_PAIRS)) {
  if (!msg.has(enKey) || !msg.has(arKey))
    throw new Error(`request-message.md misses ${enKey} or ${arKey}`);
  rows.push([enKey, msg.get(enKey), msg.get(arKey), CONTEXT[enKey], hint(msg.get(enKey)), ""]);
}

const body = rows.map((r) => r.map(csv).join(",")).join("\n") + "\n";
const target = join(here, "arabic-review.csv");
if (process.argv.includes("--check")) {
  let current = "";
  try {
    current = readFileSync(target, "utf8");
  } catch {}
  if (current !== body) {
    console.error(
      "arabic-review.csv is out of date: run node docs/history/reviews/testimonials/make.mjs",
    );
    process.exit(1);
  }
  console.log(`arabic-review.csv is current (${rows.length - 1} rows)`);
} else {
  writeFileSync(target, body);
  console.log(`wrote ${target} (${rows.length - 1} rows)`);
}
