/**
 * `libraryLatest` — the newest documents across some collections of the resource library, one
 * link card each (the Resources page's "new in the library" row). Draws nothing while the
 * collections are empty, so the page never shows an empty row.
 */
import type { LibraryDoc, LibraryLatestSection } from "@/src/constants/marketing/content";

import { More, Section } from "#components/land/kit/base";
import type { SectionProps } from "../types";
import { loadCollection } from "./list";
import { EntryGrid } from "./parts";

/** The date a document is newest by (published, dated or last updated). */
function dateOf(d: LibraryDoc): string {
  switch (d._type) {
    case "post":
      return d.publishedAt;
    case "caseStudy":
      return d.publishedAt ?? "";
    case "template":
    case "helpArticle":
      return d.updated;
    case "webinar":
      return d.date ?? "";
    case "changelogEntry":
      return d.date;
  }
}

export async function LibraryLatest({ section, site }: SectionProps<LibraryLatestSection>) {
  const { locale } = site;
  const lists = await Promise.all(section.collections.map((c) => loadCollection(c, locale)));
  const seen = new Set<string>();
  const docs = lists
    .flat()
    .filter((d) => (seen.has(d._id) ? false : (seen.add(d._id), true)))
    .map((d, i) => ({ d, i }))
    // Newest first; equal dates keep the collections' order.
    .sort((a, b) => dateOf(b.d).localeCompare(dateOf(a.d)) || a.i - b.i)
    .slice(0, section.limit ?? 3)
    .map((x) => x.d);
  if (!docs.length) return null;
  return (
    <Section section={section}>
      <EntryGrid
        docs={docs}
        heading={section.title ? "h3" : "h2"}
        labels={site.settings.labels.library}
        locale={locale}
      />
      {section.link ? (
        <More className="mt-8" href={section.link.href}>
          {section.link.label}
        </More>
      ) : null}
    </Section>
  );
}
