// Translations shipped as values in the English key order (bundle budget, row 3.8 / row 57). Shared by the console
// and Oversight builds; moved here from the console's build folder (ACA-3049).
//
// ar and ru carry the same ~15k keys as en, and the keys are over a third of each file's gzip
// (~85 KiB of ~300). English is always loaded before a translation is read (it is every key's
// fallback), so a translation module ships only its values, in the order of the English catalogue
// it imports, and rebuilds the same object when it loads. A key the translation leaves out
// (untranslated, or word for word the English) is a 0 there and stays absent, so the translator
// falls back to English for it as before. A key English doesn't have rides along as-is.

/** Integer-like keys come first in a JS object whatever their position: their order can't be kept. */
const INTEGER_KEY = /^(?:0|[1-9]\d*)$/;

export interface IndexedCatalog {
  /** Value per English key position; 0 where the translation has none. Trailing 0s trimmed. */
  values: (string | 0)[];
  /** Keys English doesn't have (stale keys the i18n check only warns about). */
  extra: Record<string, string>;
}

export function indexCatalog(
  catalog: Record<string, string>,
  sourceKeys: readonly string[],
): IndexedCatalog {
  const at = new Map<string, number>();
  sourceKeys.forEach((k, i) => {
    if (INTEGER_KEY.test(k)) throw new Error(`catalogue key "${k}" is integer-like`);
    at.set(k, i);
  });
  const values: (string | 0)[] = Array.from({ length: sourceKeys.length }, () => 0);
  const extra: Record<string, string> = {};
  for (const [k, v] of Object.entries(catalog)) {
    const i = at.get(k);
    if (i === undefined) extra[k] = v;
    else values[i] = v;
  }
  while (values.length > 0 && values[values.length - 1] === 0) values.pop();
  return { values, extra };
}

/** The decoder the module runs (plain JS: it is inlined into the bundle as text). */
const FROM_INDEXED =
  "(s, v, x) => { const k = Object.keys(s), o = {}; for (let i = 0; i < v.length; i++) if (v[i] !== 0) o[k[i]] = v[i]; return Object.assign(o, x); }";

/**
 * The translation as a module: imports the English catalogue (`sourceId`, the same module the
 * console reads English from) and rebuilds the object. Pure, so an unused import of it is dropped.
 */
export function indexedModule(sourceId: string, { values, extra }: IndexedCatalog): string {
  return [
    `import source from ${JSON.stringify(sourceId)};`,
    `export default /* @__PURE__ */ (${FROM_INDEXED})(source, ${JSON.stringify(values)}, ${JSON.stringify(extra)});`,
  ].join("\n");
}
