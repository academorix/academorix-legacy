#!/usr/bin/env node
/**
 * What the site serves for the legal pages and /trust under this process's `legal.version`
 * (`LEGAL_VERSION`, `LEGAL_EFFECTIVE_DATE`), read through the REAL loader (`getPage` / `getAll` of
 * `src/constants/marketing/content/index.ts`) the way the server renders a page, with Sanity switched ON and
 * its fetch replaced by a stub that answers from the snapshot and records every read. Prints one
 * line of JSON. Used by `legal-v22.test.mjs`, which runs it once per setting in a child process
 * (the setting is read once, when the module loads).
 *
 * Run: `node --experimental-transform-types scripts/legal-version-probe.mjs` (Node 24, mise.toml).
 */
import { existsSync, statSync } from "node:fs";
import { registerHooks } from "node:module";
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import "../../../../packages/academorix/cli/src/core/scripts/structure/ts-resolve.script.mjs";

const WEB = resolve(dirname(fileURLToPath(import.meta.url)), "..");
process.chdir(WEB);
delete process.env.SANITY_DISABLED;

const FETCH_STUB =
  "data:text/javascript," +
  encodeURIComponent("export const sanityFetch = (o) => globalThis.__legalVersionSanity(o);");
registerHooks({
  resolve(specifier, ctx, next) {
    if (specifier === "@/src/functions/sanity/fetch.function")
      return { url: FETCH_STUB, shortCircuit: true };
    if (specifier.startsWith("@/")) {
      const p = resolve(WEB, specifier.slice(2));
      for (const c of [p, `${p}.ts`, `${p}.tsx`, `${p}/index.ts`])
        if (existsSync(c) && statSync(c).isFile()) return next(pathToFileURL(c).href, ctx);
    }
    if (/^next\/[a-z-]+$/.test(specifier)) return next(`${specifier}.js`, ctx);
    return next(specifier, ctx);
  },
});
globalThis.fetch = async () => {
  throw new TypeError("fetch failed: no network in this probe");
};

const C = "../src/constants/marketing/content";
const { getAll, getPage } = await import(`${C}/index.ts`);
const { LOCAL_DOCS } = await import(`${C}/local.constant.ts`);
const { LEGAL_SETTINGS } = await import(`${C}/legal-version.constant.ts`);

/** Every read the loader sent to Sanity, answered from the snapshot. */
const calls = [];
globalThis.__legalVersionSanity = async ({ params }) => {
  calls.push({ ...params });
  const docs = LOCAL_DOCS[params.type] ?? [];
  if (params.slug !== undefined) {
    const doc = docs.find((d) => d.slug === params.slug);
    return { doc: doc ? { ...doc, language: params.language } : null, count: docs.length };
  }
  return { docs: docs.map((d) => ({ ...d, language: params.language })), count: docs.length };
};

const prose = (doc) => doc?.sections.find((s) => s._type === "prose");
const page = async (type, slug, locale = "en") => {
  const doc = await getPage(type, slug, locale);
  if (!doc) return null;
  return {
    title: doc.title,
    first: prose(doc)?.blocks[0]?.paragraphs ?? null,
    sectionTypes: doc.sections.map((s) => s._type),
    translationPending: doc.translationPending ?? false,
    noIndex: doc.seo?.noIndex ?? false,
  };
};

const out = {
  settings: LEGAL_SETTINGS,
  legalSlugs: (await getAll("legal", "en")).map((d) => d.slug),
  terms: await page("legal", "terms"),
  termsAr: await page("legal", "terms", "ar"),
  endUserTerms: await page("legal", "end-user-terms"),
  responsibleAi: await page("legal", "responsible-ai"),
  trust: await page("page", "trust"),
  trustInList: (await getAll("page", "en")).find((d) => d.slug === "trust")?.title ?? null,
  sanityReadTrust: calls.some((c) => c.type === "page" && c.slug === "trust"),
  sanityReadLegal: calls.some((c) => c.type === "legal"),
};
console.log(JSON.stringify(out));
