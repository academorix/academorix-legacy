/**
 * `libraryList` — a resource hub's documents in the 2026-11 design: link cards for posts, guides,
 * case studies, templates and webinars; the help center grouped by category with chips that jump
 * to each group; the changelog as its filtered timeline with a screen per release (board
 * LandResourcesChangelog, `./changelog.tsx`); an empty state until the first document is published. Every word comes from the section or `siteSettings.labels.library`.
 */
import type { Locale } from "@/src/functions/i18n/locale.function";
import {
  type ChangelogEntryDoc,
  type HelpArticleDoc,
  type HelpCategory,
  type IconKey,
  type LibraryListSection,
} from "@/src/constants/marketing/content";

import { More, Picto, Section, Title } from "#components/land/kit/base";
import type { SectionProps } from "../types";
import { Releases } from "./changelog";
import { loadCollection } from "./collection";
import { loadKit } from "./data";
import { EntryGrid, type LibraryLabels } from "./parts";

/** The help center's categories, each with its icon (decorative; the heading carries the words). */
const HELP_ICON: Record<HelpCategory, IconKey> = {
  gettingStarted: "rocket",
  staff: "persons",
  payments: "wallet",
  guardianApp: "phone",
  safety: "shield",
};

export { loadCollection } from "./collection";

function Help({
  docs,
  labels,
  locale,
}: {
  docs: HelpArticleDoc[];
  labels: LibraryLabels;
  locale: Locale;
}) {
  const categories = [...new Set(docs.map((d) => d.category))];
  return (
    <div className="flex flex-col gap-12 md:gap-16">
      {categories.length > 1 ? (
        <ul className="flex flex-wrap gap-2">
          {categories.map((c) => (
            <li key={c}>
              <a
                className="ld-chip h-9! gap-2! px-3.5! text-sm! font-medium max-md:h-11!"
                href={`#help-${c}`}
              >
                {labels.helpCategories[c]}
                <span className="text-muted tabular-nums">
                  {docs.filter((d) => d.category === c).length}
                </span>
              </a>
            </li>
          ))}
        </ul>
      ) : null}
      {categories.map((c) => (
        <section
          key={c}
          aria-labelledby={`help-${c}-heading`}
          className="grid scroll-mt-28 gap-6 min-[900px]:grid-cols-[minmax(0,4fr)_minmax(0,8fr)] min-[900px]:gap-(--ld-col-gap)"
          id={`help-${c}`}
        >
          <div className="flex items-center gap-4 min-[900px]:flex-col min-[900px]:items-start">
            <Picto icon={HELP_ICON[c]} />
            <Title className="text-balance" id={`help-${c}-heading`} size="h3">
              {labels.helpCategories[c]}
            </Title>
          </div>
          <EntryGrid
            columns={2}
            docs={docs.filter((d) => d.category === c)}
            labels={labels}
            locale={locale}
            showTag={false}
          />
        </section>
      ))}
    </div>
  );
}

function Empty({ section }: { section: LibraryListSection }) {
  return (
    <div className="ld-feat max-w-3xl gap-4! p-8! max-md:p-6!">
      <Picto icon="book" />
      <Title size="h3">{section.emptyTitle}</Title>
      <p className="ld-body">{section.emptyBody}</p>
      {section.emptyLink ? (
        <More href={section.emptyLink.href}>{section.emptyLink.label}</More>
      ) : null}
    </div>
  );
}

export async function LibraryList({ section, site }: SectionProps<LibraryListSection>) {
  const { locale } = site;
  const labels = site.settings.labels.library;
  const docs = await loadCollection(section.collection, locale);
  // Card titles are h3 under a section title, else h2 directly under the hub's h1.
  const heading = section.title ? "h3" : "h2";
  let body;
  if (!docs.length) body = <Empty section={section} />;
  else if (section.collection === "changelog") {
    // The changelog's own page (board LandResourcesChangelog): filters over the timeline.
    const kit = await loadKit(locale);
    body = kit ? (
      <Releases docs={docs as ChangelogEntryDoc[]} kit={kit} labels={labels} locale={locale} />
    ) : (
      <EntryGrid docs={docs} heading={heading} labels={labels} locale={locale} />
    );
  } else if (section.collection === "help")
    body = <Help docs={docs as HelpArticleDoc[]} labels={labels} locale={locale} />;
  else body = <EntryGrid docs={docs} heading={heading} labels={labels} locale={locale} />;
  // Follows the hub's hero directly: less space above.
  return (
    <Section tight section={section}>
      {body}
    </Section>
  );
}
