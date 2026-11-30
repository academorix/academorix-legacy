/** The documents a resource collection lists, in display order (a guide is not a blog post). */
import type { Locale } from "@/src/functions/i18n/locale.function";
import {
  COLLECTIONS,
  getLibrary,
  type LibraryDoc,
  type LibraryListSection,
} from "@/src/constants/marketing/content";
import { itemsOf } from "@/src/constants/marketing/content/collections.constant";

export async function loadCollection(
  collection: LibraryListSection["collection"],
  locale: Locale,
): Promise<LibraryDoc[]> {
  const docs = (await getLibrary(COLLECTIONS[collection].type, locale)) as LibraryDoc[];
  return itemsOf(collection, docs);
}
