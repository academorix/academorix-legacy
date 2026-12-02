// Academorix file contract:
// Purpose: which repository files a generated developer page may list as its `sources` (ACA-3040).
// Boundary: plain Node, no dependencies, reads nothing and writes nothing; shared by scripts/developers-gen.mjs and __tests__/developers.test.mjs.
// Runtime: node
// Governing contract: .generated/structure/docs.json
//
/** The internal collection's folder, as a repository path: no published frontmatter or JSON may name a file in it (ACA-3040). */
export const INTERNAL_PATH = "apps/academorix/docs/src/internal/";

/**
 * A page's `sources`, as published: repository files outside the internal collection. The catalogues the
 * pages are read from (actions.json, events.json) live in src/internal and have no public copy, so they are
 * never listed (the build gate check-public-build finds a path of the collection in the output); a page
 * with no other source fails here, since frontmatter v2 wants at least one.
 * @param {string} path - the page, for the message.
 * @param {string[]} sources - the files the page's claims come from.
 * @returns {string[]} the sources, once each.
 */
export function publicSources(path, sources) {
  const named = sources.filter((file) => file.startsWith(INTERNAL_PATH));
  if (named.length)
    throw new Error(`${path}: sources name the internal collection (${named.join(", ")})`);
  const unique = [...new Set(sources)];
  if (!unique.length) throw new Error(`${path}: no public source`);
  return unique;
}
