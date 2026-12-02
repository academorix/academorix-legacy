/*
 * Catalogue parts (ACA-2653 R1). A part is a slice of the shared catalogue that lives in its own file per language,
 * `assets/lang/<lang>/<part>.json`, so a product app can load it without the rest (the Venue app loads `venue` and the
 * shared namespaces). Keys keep their full dotted names: a part is where a key is stored, never what it is called.
 * `assets/lang/parts.json` lists the parts, which keys belong to each (a prefix) and how many keys each language has in it.
 *
 * Every tool that needs "all the keys of a language" (the check, the readiness and tracker scripts) reads it here:
 * `readCatalogue` is the main file plus its parts, plus the words a module moved into its own locale namespace
 * (ADR 0084 section 10.2, ACA-3070): each namespace the catalogue index lists with a `movedFrom` prefix, under its
 * old dotted keys, so a move never changes a language's keys or its coverage numbers.
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

/** `{ parts: { <name>: { prefixes: string[], keys: { <lang>: number } } } }`. */
export function readPartsConfig(pkgDir) {
  return JSON.parse(readFileSync(join(pkgDir, "assets", "lang", "parts.json"), "utf8"));
}

export const mainPath = (pkgDir, lang) => join(pkgDir, "assets", "lang", `${lang}.json`);
export const partPath = (pkgDir, lang, part) =>
  join(pkgDir, "assets", "lang", lang, `${part}.json`);

/** Whether `key` belongs to the part (it starts with one of the part's prefixes). */
export const inPart = (key, spec) => spec.prefixes.some((prefix) => key.startsWith(prefix));

/** The language of a repo-relative catalogue path (`assets/lang/ar.json` is `ar`), or null for any other file. */
export function languageOfFile(rel) {
  return /^assets\/lang\/([^/]+)\.json$/.exec(rel)?.[1] ?? null;
}

/** One language's parts, by part name; a language with no file for a part has none of its keys. */
export function readParts(pkgDir, lang) {
  const out = {};
  for (const part of Object.keys(readPartsConfig(pkgDir).parts)) {
    const file = partPath(pkgDir, lang, part);
    out[part] = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : {};
  }
  return out;
}

/** The catalogue index `academorix gen contributions` writes (ADR 0084 section 10.2), repo-relative. */
export const LOCALE_INDEX = join(".generated", "registries", "locale-namespaces.json");

/** The leaves of a namespace file, nested by path: `{ "a.b": "message" }`, each under `prefix.`. */
export function flattenNamespace(value, prefix, out = {}) {
  if (value && typeof value === "object" && !Array.isArray(value))
    for (const k of Object.keys(value)) flattenNamespace(value[k], `${prefix}.${k}`, out);
  else out[prefix] = value;
  return out;
}

/**
 * One language's words that modules moved out of the shared catalogue: every namespace of the catalogue index
 * with a `movedFrom` prefix, under its old dotted keys (`account` with `movedFrom: "auth.account"` gives
 * `auth.account.<path>`). Empty when the index is absent (a copy of this package on its own).
 */
export function readModuleNamespaces(pkgDir, lang) {
  const root = join(pkgDir, "..", "..", "..");
  const index = join(root, LOCALE_INDEX);
  if (!existsSync(index)) return {};
  const out = {};
  for (const n of JSON.parse(readFileSync(index, "utf8")).namespaces ?? []) {
    const file = n.movedFrom ? n.locales?.[lang]?.path : null;
    if (file)
      flattenNamespace(JSON.parse(readFileSync(join(root, file), "utf8")), n.movedFrom, out);
  }
  return out;
}

/** The whole catalogue of a language: the main file, every part's keys and the module namespaces' moved keys. */
export function readCatalogue(pkgDir, lang) {
  const main = JSON.parse(readFileSync(mainPath(pkgDir, lang), "utf8"));
  return Object.assign(
    {},
    main,
    ...Object.values(readParts(pkgDir, lang)),
    readModuleNamespaces(pkgDir, lang),
  );
}
