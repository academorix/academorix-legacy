#!/usr/bin/env node
/**
 * Lists what a locale's dictionary still lacks for the local snapshot (the same check as
 * `locale-parity.test.mjs`, as a work list).
 *
 *   node scripts/land-i18n.mjs                 # every document, navigation and site settings
 *   node scripts/land-i18n.mjs home pricing    # only documents whose slug starts with one of these
 *   node scripts/land-i18n.mjs --nav           # only navigation and site settings
 *   node scripts/land-i18n.mjs --json …        # machine-readable: { ar: { strings: [], marks: [] }, ru: … }
 *
 * `strings` are English texts with no translation; `marks` are English titles whose `titleMark`
 * has no translated mark that is a substring of the translated title (add it to MARKS, keyed by
 * the English title). Also prints dictionary conflicts (the same English translated two ways).
 */
import "../../../../packages/academorix/cli/src/core/scripts/structure/ts-resolve.script.mjs";

const args = process.argv.slice(2);
const json = args.includes("--json");
const navOnly = args.includes("--nav");
const prefixes = args.filter((a) => !a.startsWith("--"));

const C = "../src/constants/marketing/content";
const { LOCAL_DOCS, LOCAL_NAVIGATION, LOCAL_SITE_SETTINGS } = await import(
  `${C}/local.constant.ts`
);
const { translate } = await import(`${C}/translate.constant.ts`);
const LOCALES = { ar: await import(`${C}/ar/index.ts`), ru: await import(`${C}/ru/index.ts`) };
const DICT = { ar: LOCALES.ar.AR, ru: LOCALES.ru.RU };

const targets = [];
if (!navOnly)
  for (const docs of Object.values(LOCAL_DOCS))
    for (const doc of docs)
      if (!prefixes.length || prefixes.some((p) => doc.slug === p || doc.slug.startsWith(p)))
        targets.push([`${doc._type}-${doc.slug}`, doc]);
if (navOnly || !prefixes.length) {
  targets.push(["navigation", LOCAL_NAVIGATION], ["siteSettings", LOCAL_SITE_SETTINGS]);
}

/** The English title a `…titleMark` path belongs to. */
function titleAt(value, path) {
  const parts = path
    .replace(/\.titleMark$/, "")
    .split(/\.|\[|\]/)
    .filter(Boolean);
  let v = value;
  for (const p of parts) v = v?.[p];
  return v?.title;
}

const out = {};
for (const locale of Object.keys(LOCALES)) {
  const strings = new Set();
  const marks = new Set();
  for (const [, value] of targets)
    for (const m of translate(value, DICT[locale]).missing) {
      if (m.path.endsWith(".titleMark")) marks.add(`${titleAt(value, m.path)}  ⇒ mark "${m.text}"`);
      else strings.add(m.text);
    }
  out[locale] = {
    strings: [...strings],
    marks: [...marks],
    conflicts: LOCALES[locale].conflictingEntries(),
  };
}
if (json) console.log(JSON.stringify(out, null, 1));
else
  for (const [locale, r] of Object.entries(out)) {
    console.log(
      `\n== ${locale}: ${r.strings.length} strings, ${r.marks.length} marks, ${r.conflicts.length} conflicts`,
    );
    for (const s of r.strings) console.log(`  S ${JSON.stringify(s)}`);
    for (const s of r.marks) console.log(`  M ${s}`);
    for (const s of r.conflicts) console.log(`  CONFLICT ${JSON.stringify(s)}`);
  }
