/**
 * `libraryList` — a resource hub's documents in the 2026-11 design: link cards for posts, guides,
 * case studies, templates and webinars; the help center grouped by category with chips that jump
 * to each group; the changelog as a dated timeline; an empty state until the first document is
 * published. Every word comes from the section or `siteSettings.labels.library`.
 */
import { cn } from "@heroui/styles";

import type { Locale } from "@/lib/i18n/locale";
import {
  COLLECTIONS,
  getLibrary,
  type ChangelogEntryDoc,
  type HelpArticleDoc,
  type HelpCategory,
  type IconKey,
  type LibraryDoc,
  type LibraryListSection,
  type PostDoc,
} from "@/lib/marketing/content";

import { More, Picto, Section, Title } from "../../kit/base";
import type { SectionProps } from "../types";
import { ChangeChip, EntryGrid, Meta, metaItems, type LibraryLabels } from "./parts";
import { RichText } from "./rich-text";

/** The help center's categories, each with its icon (decorative; the heading carries the words). */
const HELP_ICON: Record<HelpCategory, IconKey> = {
  gettingStarted: "rocket",
  staff: "persons",
  payments: "wallet",
  guardianApp: "phone",
  safety: "shield",
};

/** The documents a collection lists, in display order (a guide is not a blog post). */
export async function loadCollection(
  collection: LibraryListSection["collection"],
  locale: Locale,
): Promise<LibraryDoc[]> {
  const def = COLLECTIONS[collection];
  const docs = (await getLibrary(def.type, locale)) as LibraryDoc[];
  return def.kind ? docs.filter((d) => (d as PostDoc).kind === def.kind) : docs;
}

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

function Timeline({
  docs,
  labels,
  locale,
}: {
  docs: ChangelogEntryDoc[];
  labels: LibraryLabels;
  locale: Locale;
}) {
  return (
    <ol className="flex flex-col">
      {docs.map((d, i) => (
        <li
          key={d._id}
          className="grid scroll-mt-28 gap-3 min-[900px]:grid-cols-[13rem_minmax(0,1fr)] min-[900px]:gap-10"
          id={d.slug}
        >
          <Meta
            className="flex-col! gap-1! pt-1 max-[899px]:flex-row! max-[899px]:gap-x-4!"
            items={metaItems(d, labels, locale)}
          />
          <div
            className={cn(
              "relative border-s border-separator ps-6 sm:ps-8",
              i < docs.length - 1 ? "pb-10 md:pb-14" : "pb-2",
            )}
          >
            <span
              aria-hidden="true"
              className="absolute -start-[7px] top-1.5 size-3.5 rounded-full border-2 border-background bg-mark"
            />
            <article aria-labelledby={`${d.slug}-title`} className="flex flex-col gap-4">
              <ChangeChip labels={labels} type={d.type} />
              <h2 className="ld-h3 text-balance" id={`${d.slug}-title`}>
                <a
                  className="rounded-[2px] hover:text-mark hover:underline hover:underline-offset-3 active:opacity-80 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
                  href={`#${d.slug}`}
                >
                  {d.title}
                </a>
              </h2>
              <p className="ld-lead text-muted">{d.summary}</p>
              <RichText locale={locale} newTabLabel={labels.opensInNewTab} value={d.body} />
            </article>
          </div>
        </li>
      ))}
    </ol>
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
  else if (section.collection === "changelog")
    body = <Timeline docs={docs as ChangelogEntryDoc[]} labels={labels} locale={locale} />;
  else if (section.collection === "help")
    body = <Help docs={docs as HelpArticleDoc[]} labels={labels} locale={locale} />;
  else body = <EntryGrid docs={docs} heading={heading} labels={labels} locale={locale} />;
  // Follows the hub's hero directly: less space above.
  return (
    <Section tight section={section}>
      {body}
    </Section>
  );
}
