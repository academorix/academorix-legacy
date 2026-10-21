/**
 * Help library seed (056 §5, row 12.38): one `helpCategory` per console nav section and one
 * `helpTopic` per page that has a help drawer, plus one per mobile persona tab (below), in
 * EN / AR / RU, from content that already ships — the console nav (`apps/console/src/components/dashboard/nav.ts`), the page-help registry
 * (`…/help/registry.ts`) and the i18n catalogs (`packages/figentra/i18n/locales/*.json`, the
 * `help.page.<id>.*` keys the console drawer renders). Writes `seed/help.ndjson` for
 * `sanity dataset import --missing` (a human runs it); never touches the dataset.
 *
 *   pnpm --filter @academorix/studio seed:help           # writes the file, validates everything
 *   pnpm --filter @academorix/studio seed:help --check   # validates only (part of `test`)
 *
 * Deterministic: `_id` is `<type>-<id>` with a `-ar` / `-ru` suffix, `_key`s hash their path.
 * After import, editors own the topics: an edit in the Studio shows on the topic's routes within
 * the support service's cache TTL (services/platform/support/help-topics.ts).
 */
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

import { createSchema } from "sanity";

import { NAV } from "../../console/src/components/dashboard/nav";
import { PAGE_HELP, RELATED_ROUTES } from "../../console/src/components/dashboard/help/registry";
import { schemaTypes } from "../schemaTypes";
import { validateDocument } from "./validate";

declare global {
  /** nav.ts reads Vite's `import.meta.env?.DEV`; under jiti it is undefined (the check is skipped). */
  interface ImportMeta {
    env?: { DEV?: boolean };
  }
}

type Json = null | boolean | number | string | Json[] | { [k: string]: Json };
type Doc = { _id: string; _type: string } & { [k: string]: Json };

const LOCALES = ["en", "ar", "ru"] as const;
type Locale = (typeof LOCALES)[number];

const CHECK_ONLY = process.argv.includes("--check");
const OUT = resolve(import.meta.dirname, "..", "seed", "help.ndjson");
const CATALOG_DIR = resolve(import.meta.dirname, "../../../packages/figentra/i18n/locales");

const catalogs = Object.fromEntries(
  LOCALES.map((l) => [
    l,
    JSON.parse(readFileSync(resolve(CATALOG_DIR, `${l}.json`), "utf8")) as Record<string, string>,
  ]),
) as Record<Locale, Record<string, string>>;

const errors: string[] = [];
const msg = (locale: Locale, key: string): string => {
  const v = catalogs[locale][key];
  if (typeof v !== "string" || !v.trim()) {
    errors.push(`${locale}: missing catalog key ${key}`);
    return "";
  }
  return v;
};

const suffix = (l: Locale) => (l === "en" ? "" : `-${l}`);
const key = (path: string) => createHash("sha1").update(path).digest("hex").slice(0, 12);

const block = (path: string, text: string, style = "normal", listItem?: "number"): Json => ({
  _type: "block",
  _key: key(path),
  style,
  markDefs: [],
  children: [{ _type: "span", _key: key(`${path}.s`), text, marks: [] }],
  ...(listItem ? { listItem, level: 1 } : {}),
});

/** The drawer's Overview · How to · FAQ as Portable Text (Related stays the console's own). */
function body(locale: Locale, page: string): Json[] {
  const spec = PAGE_HELP[page]!;
  const p = `help.page.${page}`;
  const out: Json[] = [];
  for (let n = 1; n <= spec.overview; n++)
    out.push(block(`${page}.o${n}`, msg(locale, `${p}.overview.${n}`)));
  out.push(block(`${page}.howTo`, msg(locale, "help.page.tab.howTo"), "h2"));
  for (const s of spec.howTo)
    out.push(block(`${page}.h.${s}`, msg(locale, `${p}.howTo.${s}`), "normal", "number"));
  out.push(block(`${page}.faq`, msg(locale, "help.page.tab.faq"), "h2"));
  for (const f of spec.faq) {
    out.push(block(`${page}.f.${f}.q`, msg(locale, `${p}.faq.${f}.q`), "h3"));
    out.push(block(`${page}.f.${f}.a`, msg(locale, `${p}.faq.${f}.a`)));
  }
  return out;
}

const docs: Doc[] = [];
const seen = new Set<string>();

NAV.forEach((entry, sectionIndex) => {
  const items = entry.kind === "group" ? entry.items : [entry];
  const pages = items.filter((i) => PAGE_HELP[i.id]);
  if (pages.length === 0) return;
  const categoryTitleKey =
    entry.kind === "group" ? `nav.group.${entry.id}` : `nav.item.${entry.id}`;
  for (const locale of LOCALES) {
    const categoryId = `helpCategory-${entry.id}${suffix(locale)}`;
    docs.push({
      _id: categoryId,
      _type: "helpCategory",
      language: locale,
      title: msg(locale, categoryTitleKey),
      slug: { _type: "slug", current: entry.id },
      order: sectionIndex,
    });
    pages.forEach((item, i) => {
      seen.add(item.id);
      const summary = msg(locale, `help.page.${item.id}.overview.1`);
      docs.push({
        _id: `helpTopic-${item.id}${suffix(locale)}`,
        _type: "helpTopic",
        language: locale,
        title: msg(locale, `help.page.${item.id}.title`),
        slug: { _type: "slug", current: item.id },
        summary,
        body: body(locale, item.id),
        category: { _type: "reference", _ref: categoryId },
        consoleRoutes: [RELATED_ROUTES[item.id] ?? item.href],
        order: i,
      });
    });
  }
});

/*
 * Mobile persona tabs: one topic per tab story (spec 053, `story.mobile.<persona>.<tab>.s<n>.*`,
 * apps/mobile/walkthroughs/stories.ts), shown on `/<persona>/<tab>`; the first tab also answers
 * `/<persona>`, so every persona screen without a closer topic gets its home help.
 */
const PERSONA_TABS = {
  coach: ["today", "roster", "plans", "me"],
  family: ["home", "schedule", "progress", "payments", "family"],
  athlete: ["home", "schedule", "progress", "goals", "me"],
} as const;
/** Category names for the persona apps — no catalog key exists for these three. */
const PERSONA_CATEGORY: Record<keyof typeof PERSONA_TABS, Record<Locale, string>> = {
  coach: { en: "Coach app", ar: "تطبيق المدرب", ru: "Приложение тренера" },
  family: { en: "Family app", ar: "تطبيق العائلة", ru: "Приложение для семьи" },
  athlete: { en: "Athlete app", ar: "تطبيق الرياضي", ru: "Приложение спортсмена" },
};

Object.entries(PERSONA_TABS).forEach(([persona, tabs], p) => {
  const who = persona as keyof typeof PERSONA_TABS;
  for (const locale of LOCALES) {
    const categoryId = `helpCategory-app-${persona}${suffix(locale)}`;
    docs.push({
      _id: categoryId,
      _type: "helpCategory",
      language: locale,
      title: PERSONA_CATEGORY[who][locale],
      slug: { _type: "slug", current: `app-${persona}` },
      order: NAV.length + p,
    });
    tabs.forEach((tab, i) => {
      const story = `story.mobile.${persona}.${tab}`;
      const slides: number[] = [];
      for (let n = 1; catalogs.en[`${story}.s${n}.title`]; n++) slides.push(n);
      if (slides.length === 0) errors.push(`${story}: no slides in the catalog`);
      const slug = `app-${persona}-${tab}`;
      docs.push({
        _id: `helpTopic-${slug}${suffix(locale)}`,
        _type: "helpTopic",
        language: locale,
        title: msg(locale, `${story}.s1.title`),
        slug: { _type: "slug", current: slug },
        summary: msg(locale, `${story}.s1.body`),
        body: slides.flatMap((n) => [
          block(`${slug}.s${n}.t`, msg(locale, `${story}.s${n}.title`), "h3"),
          block(`${slug}.s${n}.b`, msg(locale, `${story}.s${n}.body`)),
        ]),
        category: { _type: "reference", _ref: categoryId },
        mobileRoutes: i === 0 ? [`/${persona}`, `/${persona}/${tab}`] : [`/${persona}/${tab}`],
        personas: [persona],
        order: i,
      });
    });
  }
});

for (const page of Object.keys(PAGE_HELP))
  if (!seen.has(page)) errors.push(`registry page "${page}" is not under any nav section`);

const schema = createSchema({ name: "seed-help", types: schemaTypes });
for (const doc of docs) {
  const r = await validateDocument(schema, doc);
  errors.push(...r.errors.map((e) => `${doc._id}: ${e}`));
}

if (errors.length) {
  for (const e of errors) console.error(`✗ ${e}`);
  process.exit(1);
}

const topics = docs.filter((d) => d._type === "helpTopic").length / LOCALES.length;
const categories = docs.filter((d) => d._type === "helpCategory").length / LOCALES.length;
if (!CHECK_ONLY) {
  mkdirSync(resolve(OUT, ".."), { recursive: true });
  writeFileSync(OUT, `${docs.map((d) => JSON.stringify(d)).join("\n")}\n`);
}
console.log(
  `${CHECK_ONLY ? "checked" : "wrote seed/help.ndjson:"} ${topics} topics in ${categories} categories × ${LOCALES.length} locales`,
);
