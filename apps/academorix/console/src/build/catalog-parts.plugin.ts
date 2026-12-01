// Catalogue parts a lazy route loads with itself instead of the first page (bundle budget, row 3.8).
//
// `website`: the Website editor's strings (sites-builder), ~6 KiB gzip per language, minus the few
// that its chip and notice on other screens read (`stay`). The build takes them out of the en / ar
// / ru catalogues and serves them as `virtual:catalog-part/<part>/<lang>`; the route wraps itself in
// `<WebsiteStrings>` (src/components/website/website-strings.tsx), which adds them back.
import { readFileSync } from "node:fs";
import { join } from "node:path";

import type { Plugin } from "vite";

import { LANGUAGE_ALT } from "./aria-locales.plugin.ts";
import { trieModule } from "./catalog-trie.plugin.ts";

export const CATALOG_PARTS = {
  website: {
    prefix: "console.website.",
    // What screens outside the editor read: the chip, the old-page notice, the Teams page's
    // "Website" button and the shared external link's "(opens in a new tab)".
    stay: [
      "console.website.shownOnWebsite",
      "console.website.oldPage.",
      "console.website.teams.open",
      "console.website.external.newTab",
    ],
  },
} as const;

export type CatalogPart = keyof typeof CATALOG_PARTS;

const isPart = (part: string): part is CatalogPart => Object.hasOwn(CATALOG_PARTS, part);

const inPart = (key: string, part: CatalogPart) => {
  const { prefix, stay } = CATALOG_PARTS[part];
  return (
    key.startsWith(prefix) && !stay.some((s) => key === s || (s.endsWith(".") && key.startsWith(s)))
  );
};

/** The catalogue without any lazy part's keys (what the language's own chunk carries). */
export function withoutParts(catalog: Record<string, string>): Record<string, string> {
  const parts = Object.keys(CATALOG_PARTS) as CatalogPart[];
  return Object.fromEntries(
    Object.entries(catalog).filter(([k]) => !parts.some((p) => inPart(k, p))),
  );
}

/** One lazy part of the catalogue. */
export function catalogPart(
  catalog: Record<string, string>,
  part: CatalogPart,
): Record<string, string> {
  return Object.fromEntries(Object.entries(catalog).filter(([k]) => inPart(k, part)));
}

const CATALOG = new RegExp(`[\\\\/]i18n[\\\\/]assets[\\\\/]lang[\\\\/](${LANGUAGE_ALT})\\.json$`);
const PART = new RegExp(`^virtual:catalog-part\\/([a-z]+)\\/(${LANGUAGE_ALT})$`);

/**
 * The Vite side: drops the parts from the catalogues (after `consoleCatalogs` in vite.config.ts,
 * which hands on JSON) and serves each part from `localesDir`.
 */
export function catalogParts(localesDir: string): Plugin {
  return {
    name: "academorix:catalog-parts",
    enforce: "pre",
    resolveId(id) {
      return PART.test(id) ? `\0${id}` : null;
    },
    load(id) {
      const [, part, lang] = (id.startsWith("\0") && PART.exec(id.slice(1))) || [];
      if (!part || !lang || !isPart(part)) return null;
      const file = join(localesDir, `${lang}.json`);
      this.addWatchFile(file);
      const strings = catalogPart(JSON.parse(readFileSync(file, "utf8")), part);
      // A trie of the part's keys, flattened on load: the same object (src/build/catalog-trie.plugin.ts).
      return trieModule(strings);
    },
    transform(code, id) {
      if (!CATALOG.test(id)) return null;
      return { code: JSON.stringify(withoutParts(JSON.parse(code))), map: null };
    },
  };
}
