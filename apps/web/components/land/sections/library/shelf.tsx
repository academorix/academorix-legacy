/**
 * `libraryShelf` — one type of the resource library on the `/resources` hub (PAGE-TYPES section 6,
 * "no thin pages"). Below `OWN_INDEX_MIN_ITEMS` published items the type has no index page of its
 * own: the shelf lists every item, and `/resources/<hub>` redirects to this shelf
 * (`/resources#<hub>`, the section's anchor). From that many on, the shelf shows the newest few
 * and a quiet link to the type's own index. Draws nothing while the type is empty: no "nothing here
 * yet" shelf. No board was drawn yet: the cards are the library's link cards (`EntryGrid`).
 */
import { localePath } from "@/lib/i18n/locale";
import type { LibraryShelfSection } from "@/lib/marketing/content";
import { COLLECTIONS, hubHref, hubMode } from "@/lib/marketing/content/collections";

import { More, Section } from "../../kit/base";
import type { SectionProps } from "../types";
import { loadCollection } from "./list";
import { EntryGrid } from "./parts";

export async function LibraryShelf({ section, site }: SectionProps<LibraryShelfSection>) {
  const { locale } = site;
  const docs = await loadCollection(section.collection, locale);
  if (!docs.length) return null;
  const mode = hubMode(section.collection, docs.length);
  const shown = mode === "index" ? docs.slice(0, section.limit ?? 3) : docs;
  const link =
    mode === "index" && section.allLabel ? (
      <More href={localePath(hubHref(section.collection, docs.length), locale)}>
        {section.allLabel}
      </More>
    ) : null;
  // The anchor `/resources/<hub>` redirects to while the type has no index of its own.
  const anchor = section.anchor ?? COLLECTIONS[section.collection].hub;
  return (
    <Section headAside={link} section={{ ...section, anchor }}>
      <EntryGrid
        docs={shown}
        heading={section.title ? "h3" : "h2"}
        labels={site.settings.labels.library}
        locale={locale}
      />
    </Section>
  );
}
