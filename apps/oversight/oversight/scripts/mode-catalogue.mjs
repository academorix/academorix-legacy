/*
 * The catalogue of a build mode (README "Production mode"). Pure: `vite.config.ts` hands it each
 * `locales/<code>/oversight.json` while it is imported, `check-strings.mjs` and `src/functions/__tests__/mode-catalogue.test.ts`
 * check it, nothing else reads it.
 *
 * Two rules, both decided by the catalogue itself, so no screen hard-codes a second wording:
 *
 *   1. A key `X@production` is the production wording of the key `X`. A production build puts its value under `X`
 *      and drops it; a demo build drops every `@production` key. The screen asks for `X` in both modes.
 *   2. The words of the demo (`oversight.demo.*`: the Demo menu, the invitation-code page, the sample sign-in,
 *      the preview strip) and of the academy's side (`oversight.academySide.*`: sample pages of the academy's own
 *      console, demo only) are not in a production build at all. The code that asks for them is behind
 *      `isDemo` (lib/mode.ts), so no production screen can.
 */

export const PRODUCTION_SUFFIX = "@production";

/** Keys with these prefixes exist only in a demo build. */
export const DEMO_ONLY_PREFIXES = ["oversight.demo.", "oversight.academySide."];

export const isDemoOnlyKey = (key) => DEMO_ONLY_PREFIXES.some((prefix) => key.startsWith(prefix));

/**
 * Whether a module id is one of Oversight's catalogue files: `<code>/oversight.json` in the i18n package's
 * `assets/lang` folder (or the older `locales` folder). `vite.config.ts` hands only these to `catalogueForMode`; a
 * test that missed the folder the files moved to would leave the demo's words in a production build.
 */
export const isCatalogueFile = (id) =>
  /[\\/](?:locales|lang)[\\/][^\\/]+[\\/]oversight\.json(\?|$)/.test(id);

/**
 * Whether a module id is English's catalogue file (`en/oversight.json`): the one `vite.config.ts` names in its
 * `manualChunks`. A test holds it to the real path, since the rule once named a folder the files had left.
 */
export const isEnglishCatalogueFile = (id) =>
  /[\\/](?:locales|lang)[\\/]en[\\/]oversight\.json(\?|$)/.test(id);

/** The catalogue as the given build mode sees it. */
export function catalogueForMode(catalogue, mode) {
  const out = {};
  for (const [key, value] of Object.entries(catalogue)) {
    if (key.endsWith(PRODUCTION_SUFFIX)) continue;
    if (mode === "production") {
      if (isDemoOnlyKey(key)) continue;
      const production = catalogue[`${key}${PRODUCTION_SUFFIX}`];
      out[key] = production ?? value;
    } else out[key] = value;
  }
  return out;
}

/**
 * The sentences only the demo says, for `check-no-fixtures --dist` to look for in a production build: the words of
 * every demo-only key and the demo wording of every key that has a production one. A sentence is left out when it
 * is too short to be telling, when it holds a character a bundle writes differently (a quote, a backslash, a line
 * break), or when a message the production build keeps contains it (a shared phrase proves nothing).
 */
export function demoOnlyPhrases(catalogue, minLength = 16) {
  const production = catalogueForMode(catalogue, "production");
  const kept = Object.values(production);
  const phrases = new Set();
  for (const [key, value] of Object.entries(catalogue)) {
    if (key.endsWith(PRODUCTION_SUFFIX)) continue;
    if (!(isDemoOnlyKey(key) || production[key] !== value)) continue;
    if (value.length < minLength || /["\\\n\r]/.test(value)) continue;
    if (kept.some((message) => message.includes(value))) continue;
    phrases.add(value);
  }
  return [...phrases];
}

const values = (message) =>
  new Set([...message.matchAll(/\{\s*([A-Za-z_][A-Za-z0-9_]*)\s*[,}]/g)].map((m) => m[1]));

/** What is wrong with the `@production` keys of one catalogue (an empty list when it is sound). */
export function modeCatalogueProblems(catalogue) {
  const problems = [];
  for (const [key, value] of Object.entries(catalogue)) {
    if (!key.endsWith(PRODUCTION_SUFFIX)) continue;
    const base = key.slice(0, -PRODUCTION_SUFFIX.length);
    if (!(base in catalogue)) {
      problems.push(`${key}: there is no key ${base} to give a production wording`);
      continue;
    }
    if (isDemoOnlyKey(base))
      problems.push(`${key}: ${base} is demo-only, so it has no production wording`);
    if (base.endsWith(PRODUCTION_SUFFIX))
      problems.push(`${key}: a production wording of a production wording`);
    const known = values(catalogue[base]);
    for (const name of values(value))
      if (!known.has(name)) problems.push(`${key}: uses {${name}}, which ${base} does not have`);
    if (/\b(demo|beta|sample data|sample world)\b/i.test(value))
      problems.push(`${key}: the production wording still says demo, beta or sample`);
  }
  return problems;
}
