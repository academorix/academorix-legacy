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
 * Checked in English and Russian (the two cased scripts we ship); Arabic has no case.
 *
 *   node scripts/check-settings-titles.mjs          (also run by check-platform.mjs, so by `pnpm lint`)
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..", "..", "..", "..");
const locales = join(root, "packages", "figentra", "i18n", "assets", "lang");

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

export async function checkSettingsTitles() {
  const { SETTINGS_PAGES } = await import(
    join(root, "packages", "academorix", "api", "src", "core", "generated", "settings.ts")
  );
  const groupIds = [...new Set(SETTINGS_PAGES.flatMap((p) => p.groups.map((g) => g.id)))];
  const pageIds = SETTINGS_PAGES.map((p) => p.id);
  let failed = 0;
  for (const lang of ["en", "ru"]) {
    const catalogue = JSON.parse(readFileSync(join(locales, `${lang}.json`), "utf8"));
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
