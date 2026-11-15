/**
 * New section types of the "library" area (`/resources`, the resource hubs, `/legal`) — mirrors
 * `apps/web/lib/marketing/content/schema/land/library.ts` field for field.
 */
import { defineSection, num, strList, typed } from "../../helpers";
import { LIBRARY_COLLECTIONS } from "../../lists";

export const libraryLatest = defineSection(
  "libraryLatest",
  "Library: newest documents",
  [
    strList("collections", {
      required: true,
      list: LIBRARY_COLLECTIONS.filter((c) => c.value !== "changelog"),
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

export const SECTIONS: ReturnType<typeof defineSection>[] = [libraryLatest];
