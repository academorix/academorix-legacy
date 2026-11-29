/** The documents a resource collection lists, in display order (a guide is not a blog post). */
import type { Locale } from "@/lib/i18n/locale";
import {
  COLLECTIONS,
  getLibrary,
  type LibraryDoc,
  type LibraryListSection,
} from "@/lib/marketing/content";
import { itemsOf } from "@/lib/marketing/content/collections";

export async function loadCollection(
  collection: LibraryListSection["collection"],
  locale: Locale,
): Promise<LibraryDoc[]> {
  const docs = (await getLibrary(COLLECTIONS[collection].type, locale)) as LibraryDoc[];
  return itemsOf(collection, docs);
}
