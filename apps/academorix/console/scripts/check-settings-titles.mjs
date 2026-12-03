#!/usr/bin/env node
/*
 * Settings section titles (backlog E3): every settings page and section title starts with a
 * capital (sentence case), and none is missing from the catalogue. A group or page of the
 * settings framework without a `settingGroup.<id>` / `settingPage.<id>` entry renders its raw
 * id ("messaging", "rsvp") beside "Coaching" and "Units"; that is what this gate stops.
 *
 *   titles   a catalogue entry that is a settings title and starts with a lowercase letter
 *   missing  a framework group / page id with no catalogue title
 *
 * Checked in English and Russian (the two cased scripts we ship); Arabic has no case. A language is
 * read whole, as the console loads it: the flat file, its catalogue parts and the words modules keep
 * in their own locale namespaces under their `movedFrom` keys (ADR 0084 section 10, ACA-3070; e.g.
 * apps/academorix/console/assets/lang/<locale>/settings.groups.json gives settingGroup.<id>). A title
 * the i18n legal-text rule leaves to the approved language (packages/figentra/i18n/check.config.json
 * legalTexts, whose targets name assets/lang/<locale>.json; e.g. settingGroup.legal in Russian until
 * a native sign-off) is read as the reader sees it: the English title, which must itself be present
 * and sentence case.
 *
 *   node scripts/check-settings-titles.mjs          (also run by check-platform.mjs, so by `pnpm lint`)
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..", "..", "..", "..");
const i18nDir = join(root, "packages", "figentra", "i18n");

/** Catalogue keys whose value is a settings page or section title. */
export const isSettingsTitleKey = (key) =>
  /^settingGroup\.[^.]+$/.test(key) ||
  /^settingPage\.[^.]+$/.test(key) ||
  /^settings\.item\.[^.]+$/.test(key) ||
  /^console\.settings\..*(\.title|Title)$/.test(key);

/** Problems (`{ key, why }`) in one catalogue, for the framework's group and page ids. */
export function findTitleProblems(catalogue, { groupIds = [], pageIds = [] } = {}) {
  const problems = [];
  for (const [key, value] of Object.entries(catalogue)) {
    if (!isSettingsTitleKey(key) || typeof value !== "string") continue;
    const first = value.trim().charAt(0);
    // A cased lowercase letter (digits, quotes and Arabic letters have no case).
    if (first && first === first.toLocaleLowerCase() && first !== first.toLocaleUpperCase())
      problems.push({ key, why: `title "${value}" starts with a lowercase letter` });
  }
  for (const id of groupIds)
    if (!catalogue[`settingGroup.${id}`])
      problems.push({ key: `settingGroup.${id}`, why: "framework group has no title" });
  for (const id of pageIds)
    if (!catalogue[`settingPage.${id}`])
      problems.push({ key: `settingPage.${id}`, why: "framework page has no title" });
  return problems;
}

/**
 * A catalogue as its reader sees it: each legal key it leaves out on purpose (the i18n legal-text
 * rule) shows the approved English text. Mutates and returns `catalogue`.
 */
export function withApprovedLegalTexts(catalogue, approved, legalKeys) {
  for (const key of legalKeys)
    if (!Object.hasOwn(catalogue, key) && Object.hasOwn(approved, key))
      catalogue[key] = approved[key];
  return catalogue;
}

/**
 * Whether the i18n legal-text rule names a language's catalogue as a target (it may then lack the
 * legal keys on purpose). check.config.json names targets by their path in the i18n package,
 * `assets/lang/<locale>.json`.
 */
export const isLegalTarget = (targets, lang) =>
  (targets ?? []).includes(`assets/lang/${lang}.json`);

export async function checkSettingsTitles() {
  const { SETTINGS_PAGES } = await import(
    join(root, "packages", "academorix", "api", "src", "core", "generated", "settings.ts")
  );
  const groupIds = [...new Set(SETTINGS_PAGES.flatMap((p) => p.groups.map((g) => g.id)))];
  const pageIds = SETTINGS_PAGES.map((p) => p.id);
  // Loaded only here, so the unit test of findTitleProblems needs no i18n package.
  const { legalTextKeys } = await import(
    join(root, "packages", "figentra", "i18n", "src", "core", "check", "check.ts")
  );
  // The main file, its parts and the module namespaces' moved words, as the console and the i18n check read it.
  const { readCatalogue } = await import(join(i18nDir, "scripts", "catalogue-parts.mjs"));
  const i18nConfig = JSON.parse(readFileSync(join(i18nDir, "check.config.json"), "utf8"));
  const legal = i18nConfig.legalTexts ?? { targets: [], patterns: [], keys: {}, except: {} };
  const en = readCatalogue(i18nDir, "en");
  const legalKeys = legalTextKeys(en, {
    patterns: legal.patterns ?? [],
    keys: legal.keys ?? {},
    except: legal.except ?? {},
  });
  let failed = 0;
  for (const lang of ["en", "ru"]) {
    const catalogue = lang === "en" ? en : readCatalogue(i18nDir, lang);
    if (isLegalTarget(legal.targets, lang)) withApprovedLegalTexts(catalogue, en, legalKeys);
    for (const p of findTitleProblems(catalogue, { groupIds, pageIds })) {
      failed++;
      console.error(`  ✗ ${lang}.json: ${p.key}: ${p.why}`);
    }
  }
  if (failed) {
    console.error(
      `\nSettings titles: ${failed} problem(s). Titles are sentence case, from the catalogue.`,
    );
    process.exit(1);
  }
  console.log("Settings titles: all sentence case, none missing.");
}

if (process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href)
  await checkSettingsTitles();
