/** Resource library list — mirrors `LibraryListSection` in `content/schema/library.ts`. */
import { defineSection, str, text, typed } from "../helpers.constant";
import { LIBRARY_COLLECTIONS } from "../lists.constant";

export const libraryList = defineSection(
  "libraryList",
  "Library list",
  [
    str("collection", {
      required: true,
      list: LIBRARY_COLLECTIONS,
      description: "Which documents to list. The changelog renders as a timeline.",
    }),
    str("emptyTitle", { required: true, description: "Shown while the list is empty." }),
    text("emptyBody", { required: true }),
    typed("emptyLink", "linkRef", { description: "Optional link in the empty state." }),
  ],
  { description: "Lists a resource hub's documents, newest first, with an empty state." },
);

export const LIBRARY_SECTIONS = [libraryList];
