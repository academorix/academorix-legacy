/**
 * New section types of the "library" area (`/resources`, the resource hubs, `/legal`) — mirrors
 * `apps/web/lib/marketing/content/schema/land/library.ts` field for field: `libraryLatest`, and
 * `libraryShelf` (one type of the library on the `/resources` hub, PAGE-TYPES section 6).
 */
import { defineSection, num, str, strList, typed } from "../../helpers";
import { LIBRARY_COLLECTIONS } from "../../lists";

export const libraryLatest = defineSection(
  "libraryLatest",
  "Library: newest documents",
  [
    strList("collections", {
      required: true,
      // Not the changelog (no entry pages), case studies or webinars (withdrawn until real content
      // exists) or help (the Help Centre app): none of them has documents with a page here.
      list: LIBRARY_COLLECTIONS.filter(
        (c) => !["changelog", "caseStudies", "webinars", "help"].includes(c.value),
      ),
      description: "Which collections to take the newest documents from.",
    }),
    num("limit", {
      integer: true,
      min: 1,
      max: 6,
      description: "How many cards (3 by default, one row on a wide screen).",
    }),
    typed("link", "linkRef", { description: "A quiet link under the cards." }),
  ],
  {
    description:
      "The newest documents across some resource collections, one card each. Shows nothing while they are empty.",
  },
);

/** The types that can have an index page of their own (PAGE-TYPES section 6). */
const SHELF_COLLECTIONS = LIBRARY_COLLECTIONS.filter((c) =>
  ["blog", "guides", "templates", "changelog"].includes(c.value),
);

export const libraryShelf = defineSection(
  "libraryShelf",
  "Library: shelf on the Resources hub",
  [
    str("collection", {
      required: true,
      list: SHELF_COLLECTIONS,
      description:
        "Which type of the library. Below six published items the shelf lists every item and the type's own index address redirects here; from six on it shows the newest and links to the index.",
    }),
    num("limit", {
      integer: true,
      min: 1,
      max: 6,
      description: "With an index page of its own: how many of the newest items (3 by default).",
    }),
    str("allLabel", {
      description: "The quiet link to the type's own index page, shown only when it has one.",
    }),
  ],
  {
    description:
      "One type of the resource library on /resources. Its anchor is the type's address (blog, guides, templates, changelog). Shows nothing while the type is empty.",
  },
);

export const SECTIONS: ReturnType<typeof defineSection>[] = [libraryLatest, libraryShelf];
