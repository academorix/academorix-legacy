/**
 * The pages the sitemap lists, derived from the English snapshot the way `app/sitemap.ts` derives
 * them from the dataset (documents of the five page types, the resource-library documents that
 * have a page, and the facts page), with the same rules: not `noindex`, not hidden in the site
 * settings, `isListablePath` (no token page, no moved page) and no hub that is a shelf. Shared by
 * `sitemap.test.mjs` and `noindex.test.mjs`; no browser, no network, no build.
 *
 * `app/sitemap.ts` itself cannot be imported by a test (its `@/` imports are bundler aliases), so
 * the tests also pin that it calls the same rules.
 */
import "../../../../packages/academorix/cli/src/core/scripts/structure/ts-resolve.script.mjs";

const C = "../src/constants/marketing/content";
const { LOCAL_DOCS } = await import(`${C}/local.constant.ts`);
const { LOCAL_LIBRARY } = await import(`${C}/library/index.ts`);
const { COLLECTIONS, collectionOfHub, hubMode, itemsOf, libraryPath } = await import(
  `${C}/collections.constant.ts`
);
const { docIndexing } = await import("../src/functions/marketing/indexing.function.ts");
const { isListablePath } = await import("../src/functions/marketing/sitemap-rules.function.ts");
const { FACTS_PATH } = await import("../src/functions/marketing/facts-labels.function.ts");

/** `siteSettings.careersVisible` is false: the page is switched off (`hiddenPaths`). */
export const HIDDEN = ["/careers"];

const pathOf = (doc) => {
  switch (doc._type) {
    case "page":
      return doc.path;
    case "sport":
      return `/sports/${doc.slug}`;
    case "solution":
      return `/solutions/${doc.slug}`;
    case "resource":
      return `/resources/${doc.slug}`;
    case "legal":
      return `/legal/${doc.slug}`;
    default:
      throw new Error(`unknown document type ${doc._type}`);
  }
};

/** Every document of the five page types, English: { path, doc }. */
export const pageDocs = Object.values(LOCAL_DOCS)
  .flat()
  .map((doc) => ({ path: pathOf(doc), doc }));

/** The `/resources/<hub>` addresses that redirect to their shelf (below six published items). */
export const shelfHubs = new Set(
  Object.values(COLLECTIONS).flatMap((def) => {
    const collection = collectionOfHub(def.hub);
    const docs = LOCAL_LIBRARY[def.type]?.en ?? [];
    return hubMode(collection, itemsOf(collection, docs).length) === "index"
      ? []
      : [`/resources/${def.hub}`];
  }),
);

/** Resource-library documents with a page of their own (articles, playbooks, templates). */
export const libraryPages = Object.values(COLLECTIONS)
  .filter((def) => def.detail)
  .flatMap((def) =>
    (LOCAL_LIBRARY[def.type]?.en ?? [])
      .filter((d) => !def.kind || d.kind === def.kind)
      .map((doc) => ({ path: libraryPath(doc), doc })),
  );

/** English paths the sitemap lists. */
export const listedPaths = [
  ...pageDocs
    .filter(
      ({ path, doc }) =>
        !docIndexing(doc, "en").noIndex &&
        !HIDDEN.includes(path) &&
        isListablePath(path) &&
        !shelfHubs.has(path),
    )
    .map(({ path }) => path),
  ...libraryPages.filter(({ path }) => isListablePath(path)).map(({ path }) => path),
  FACTS_PATH,
];
