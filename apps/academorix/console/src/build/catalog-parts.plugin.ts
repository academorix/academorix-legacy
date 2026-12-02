// Catalogue parts a lazy route loads with itself instead of the first page (bundle budget, row 3.8).
//
// `website`: the Website editor's strings (sites-builder), ~6 KiB gzip per language, minus the few
// that its chip and notice on other screens read (`stay`). The build takes them out of the en / ar
// / ru catalogues and serves them as `virtual:catalog-part/<part>/<lang>`; the route wraps itself in
// `<WebsiteStrings>` (src/components/website/website-strings.tsx), which adds them back.
//
// `venue` (ACA-2653 R1): the Venue views' strings (`console.venue*`). Unlike `website` they are not cut out of the
// shared catalogue at build time: they are stored in a file of their own per language
// (`packages/figentra/i18n/assets/lang/<lang>/venue.json`, listed in `assets/lang/parts.json`) so the Venue app can load
// them without the console's catalogue. The build serves that file as `virtual:catalog-part/venue/<lang>`
// (a translation in the order of English's keys, without the values equal to English's, as the main catalogues are);
// each Venue route wraps itself in `<VenueStrings>` (apps/academorix/venue/src/components/i18n/venue-strings.tsx). Since R3 the
// console imports no Venue view, so no console chunk asks for this part (ADR 0079 guards: product-guards.ts).
import { readFileSync } from "node:fs";
import { join } from "node:path";

import type { Plugin } from "vite";

import { LANGUAGE_ALT } from "./aria-locales.plugin.ts";
import { indexCatalog, indexedModule } from "@academorix/i18n/strings/indexed";
import { dropSameAsSource } from "./catalog-prune.plugin.ts";
import { trieModule, trieOrder } from "@academorix/i18n/strings/trie";

/** A part cut out of the shared catalogue by key prefix, or one stored in its own file per language. */
type PartSpec =
  | { readonly prefix: string; readonly stay: readonly string[] }
  | { readonly file: string };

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
  venue: { file: "venue.json" },
} as const satisfies Record<string, PartSpec>;

export type CatalogPart = keyof typeof CATALOG_PARTS;

const isPart = (part: string): part is CatalogPart => Object.hasOwn(CATALOG_PARTS, part);

/** Whether the shared catalogue's `key` is cut out of it into the part (a part in its own file has no keys there). */
const inPart = (key: string, part: CatalogPart) => {
  const spec: PartSpec = CATALOG_PARTS[part];
  if ("file" in spec) return false;
  const { prefix, stay } = spec;
  return (
    key.startsWith(prefix) && !stay.some((s) => key === s || (s.endsWith(".") && key.startsWith(s)))
  );
};

/** The catalogue without any lazy part's keys (what the language's own chunk carries). */
export function withoutParts(catalog: Record<string, string>): Record<string, string> {
  const parts = Object.keys(CATALOG_PARTS).filter(isPart);
  return Object.fromEntries(
    Object.entries(catalog).filter(([k]) => !parts.some((p) => inPart(k, p))),
  );
}

/** One lazy part of the catalogue, cut out by prefix (a part in its own file is read from the file instead). */
export function catalogPart(
  catalog: Record<string, string>,
  part: CatalogPart,
): Record<string, string> {
  return Object.fromEntries(Object.entries(catalog).filter(([k]) => inPart(k, part)));
}

const CATALOG = new RegExp(`[\\\\/]i18n[\\\\/]assets[\\\\/]lang[\\\\/](${LANGUAGE_ALT})\\.json$`);
const PART = new RegExp(`^virtual:catalog-part\\/([a-z]+)\\/(${LANGUAGE_ALT})$`);

const readJson = (file: string): Record<string, string> => JSON.parse(readFileSync(file, "utf8"));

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
      const spec: PartSpec = CATALOG_PARTS[part];
      if ("file" in spec) {
        const file = join(localesDir, lang, spec.file);
        this.addWatchFile(file);
        const strings = readJson(file);
        // English as a trie of its keys, flattened on load (build/catalog-trie.ts).
        if (lang === "en") return trieModule(strings);
        // A translation's values in the order of the English module it is always loaded with (the Venue views
        // import English's part; build/catalog-index.ts), without the values equal to English's.
        const enFile = join(localesDir, "en", spec.file);
        this.addWatchFile(enFile);
        const en = readJson(enFile);
        return indexedModule(
          `virtual:catalog-part/${part}/en`,
          indexCatalog(dropSameAsSource(strings, en), trieOrder(en)),
        );
      }
      const file = join(localesDir, `${lang}.json`);
      this.addWatchFile(file);
      const strings = catalogPart(readJson(file), part);
      // A trie of the part's keys, flattened on load: the same object (packages/figentra/i18n/src/core/strings/trie.ts).
      return trieModule(strings);
    },
    transform(code, id) {
      if (!CATALOG.test(id)) return null;
      return { code: JSON.stringify(withoutParts(JSON.parse(code))), map: null };
    },
  };
}
