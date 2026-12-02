#!/usr/bin/env node
/**
 * Writes the Arabic and Russian dictionaries as static assets: `public/i18n/ar.json` and
 * `public/i18n/ru.json`, `{ strings, marks, scoped? }`, from their TypeScript sources
 * (`lib/marketing/content/{ar,ru}`), which stay the place they are written (and what
 * `apps/academorix/cms/scripts/seed.ts` reads).
 *
 * Why (ACA-2031): imported into the server code, the two dictionaries were copied into every route
 * chunk group of the Worker (pages, Open Graph cards, sitemap, llms.txt, manifest), their Arabic
 * and Cyrillic text escaped to `\uXXXX` by the bundler, until the Worker passed Cloudflare's
 * 64 MiB limit. As assets they are read like the twelve on-demand languages
 * (`src/constants/marketing/content/dictionaries.constant.ts`): from `public/` during `next build` (where Arabic and
 * Russian are prerendered), from the `ASSETS` binding in the Worker.
 *
 *   node scripts/gen-dictionary-assets.mjs           write both files
 *   node scripts/gen-dictionary-assets.mjs --check   exit 1 when a file is stale (writes nothing)
 *
 * A language with no native review recorded in `@academorix/i18n` (Russian today; Arabic is native)
 * is written without its legal and consent entries (`land-legal.mjs` `legalFilter`, CTO rulings of
 * 29 Nov 2026, ACA-2837): the TypeScript source keeps them, the asset the site reads does not.
 *
 * Run it after editing a dictionary under `content/ar` or `content/ru`;
 * `pnpm test` runs it with --check and fails on drift; `build:cf` regenerates both. It needs Node's type transform (Node 24,
 * `mise.toml`) and re-runs itself with it when started without.
 */
import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { legalFilter, renderAsset } from "./land-legal.mjs";

const WEB = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const TRANSFORM = "--experimental-transform-types";

/** The dictionary locales written as assets, and their TypeScript module + export. */
export const DICTIONARY_ASSETS = [
  { locale: "ar", module: "ar/index.ts", name: "AR" },
  { locale: "ru", module: "ru/index.ts", name: "RU" },
];

/** Where a locale's asset is written. */
export const assetPath = (locale) => join(WEB, "public", "i18n", `${locale}.json`);

/**
 * The file text of a dictionary asset (same layout as the twelve on-demand languages), plus the
 * section words (`scoped`, by section type) when the dictionary has any (`land-legal.mjs`).
 */
export { renderAsset };

/** `{ locale, path, text }` for every dictionary asset, from the TypeScript dictionaries. */
export async function dictionaryAssets() {
  await import("../../../../packages/academorix/cli/src/core/scripts/structure/ts-resolve.script.mjs");
  const served = await legalFilter();
  const out = [];
  for (const { locale, module, name } of DICTIONARY_ASSETS) {
    const mod = await import(join(WEB, "src", "constants", "marketing", "content", module));
    out.push({ locale, path: assetPath(locale), text: renderAsset(served(locale, mod[name])) });
  }
  return out;
}

const read = (path) => {
  try {
    return readFileSync(path, "utf8");
  } catch {
    return null;
  }
};

async function main() {
  const check = process.argv.includes("--check");
  const stale = [];
  for (const { locale, path, text } of await dictionaryAssets()) {
    if (read(path) === text) continue;
    if (check) stale.push(locale);
    else {
      writeFileSync(path, text);
      console.log(`wrote public/i18n/${locale}.json`);
    }
  }
  if (stale.length) {
    console.error(
      `public/i18n/{${stale.join(",")}}.json are stale: run node scripts/gen-dictionary-assets.mjs`,
    );
    process.exit(1);
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.execArgv.includes(TRANSFORM)) await main();
  else {
    // Same rule as run-node-tests.mjs: the pinned Node has the flag; a newer one runs on mise's.
    const flags = [TRANSFORM, "--no-warnings=ExperimentalWarning"];
    const pinned = process.allowedNodeEnvironmentFlags.has(TRANSFORM);
    const args = [...flags, fileURLToPath(import.meta.url), ...process.argv.slice(2)];
    const r = pinned
      ? spawnSync(process.execPath, args, { stdio: "inherit" })
      : spawnSync("mise", ["exec", "--", "node", ...args], { stdio: "inherit" });
    process.exit(r.status ?? 1);
  }
}
