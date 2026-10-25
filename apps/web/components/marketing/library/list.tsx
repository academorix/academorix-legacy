/**
 * `libraryList` — a resource hub's documents: article cards for posts, guides, case studies
 * and templates; upcoming/recorded rows for webinars; categories for the help center; a dated
 * timeline for the changelog. Every label comes from `siteSettings.labels.library`.
 */
import { ArrowRight } from "@gravity-ui/icons";
import { cn } from "@heroui/styles";
import Link from "next/link";

import {
  COLLECTIONS,
  getLibrary,
  libraryPath,
  type ChangelogEntryDoc,
  type HelpArticleDoc,
  type LibraryDoc,
  type LibraryListSection,
  type LibraryTypeMap,
  type PostDoc,
  type SiteSettingsDoc,
  type WebinarDoc,
} from "@/lib/marketing/content";
import { fill } from "@/lib/marketing/copy";
import { localePath, type Locale } from "@/lib/i18n/locale";

import { Badge } from "../badge";
import { SectionShell, cardCls, textLinkCls } from "../sections/shell";
import type { SectionProps } from "../sections/types";
import { SmartLink } from "../smart-link";
import { RichText } from "./rich-text";
import { formatDate } from "./format";

type Labels = SiteSettingsDoc["labels"]["library"];

/** Meta line under a card title: date, reading time, category… */
export function metaLine(doc: LibraryDoc, labels: Labels, locale: Locale): string[] {
  switch (doc._type) {
    case "post":
      return [
        labels.kinds[doc.kind],
        formatDate(doc.publishedAt, locale),
        fill(labels.readingTime, { minutes: doc.readingMinutes }, locale),
      ];
    case "caseStudy":
      return [doc.academy, doc.location ?? ""].filter(Boolean);
    case "template":
      return [doc.category, doc.format];
    case "webinar":
      return [
        doc.status === "upcoming" ? labels.upcoming : labels.recorded,
        doc.date ? formatDate(doc.date, locale) : labels.dateTbc,
        doc.durationMinutes ? fill(labels.duration, { minutes: doc.durationMinutes }, locale) : "",
      ].filter(Boolean);
    case "helpArticle":
      return [labels.helpCategories[doc.category]];
    case "changelogEntry":
      return [formatDate(doc.date, locale), fill(labels.version, { version: doc.version })];
  }
}

function Card({ doc, labels, locale }: { doc: LibraryDoc; labels: Labels; locale: Locale }) {
  return (
    <li
      className={cn(
        cardCls,
        "group relative flex flex-col gap-3 p-6 transition-shadow hover:shadow-[0_0_0_1.5px_var(--mark)]",
      )}
    >
      <p className="flex flex-wrap gap-x-2 gap-y-1 font-mono text-[11px] tracking-[0.08em] text-muted uppercase">
        {metaLine(doc, labels, locale).map((m, i) => (
          <span key={i}>
            {i > 0 ? <span aria-hidden>· </span> : null}
            {m}
          </span>
        ))}
      </p>
      <h3 className="type-h3 text-balance">
        <Link
          className="after:absolute after:inset-0 focus-visible:outline-none"
          href={localePath(libraryPath(doc), locale)}
        >
          {doc.title}
        </Link>
      </h3>
      <p className="text-sm text-muted">{doc.summary}</p>
      <span className="mt-auto inline-flex items-center gap-1.5 text-sm font-semibold text-link">
        {labels.read}
        <ArrowRight
          aria-hidden
          className="size-4 transition-transform group-hover:translate-x-1 motion-reduce:transition-none rtl:-scale-x-100 rtl:group-hover:-translate-x-1"
        />
      </span>
    </li>
  );
}

function Grid({ docs, labels, locale }: { docs: LibraryDoc[]; labels: Labels; locale: Locale }) {
  return (
    <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      {docs.map((d) => (
        <Card key={d._id} doc={d} labels={labels} locale={locale} />
      ))}
    </ul>
  );
}

function Help({
  docs,
  labels,
  locale,
}: {
  docs: HelpArticleDoc[];
  labels: Labels;
  locale: Locale;
}) {
  const categories = [...new Set(docs.map((d) => d.category))];
  return (
    <div className="flex flex-col gap-12">
      {categories.map((c) => (
        <section key={c} aria-labelledby={`help-${c}`} className="flex flex-col gap-4">
          <h2 className="type-label text-muted" id={`help-${c}`}>
            {labels.helpCategories[c]}
          </h2>
          <Grid docs={docs.filter((d) => d.category === c)} labels={labels} locale={locale} />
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
  labels: Labels;
  locale: Locale;
}) {
  const tone = { new: "new", improved: "soon", fixed: "neutral" } as const;
  return (
    <ol className="relative flex max-w-3xl flex-col gap-10 border-s border-separator ps-6 sm:ps-8">
      {docs.map((d) => (
        <li key={d._id} className="relative scroll-mt-28" id={d.slug}>
          <span
            aria-hidden
            className="absolute -start-[31px] top-1.5 size-3 rounded-full border-2 border-background bg-mark sm:-start-[39px]"
          />
          <article aria-labelledby={`${d.slug}-title`} className="flex flex-col gap-3">
            <p className="flex flex-wrap items-center gap-2 font-mono text-[11px] tracking-[0.08em] text-muted uppercase">
              <time dateTime={d.date}>{formatDate(d.date, locale)}</time>
              <span aria-hidden>·</span>
              <span>{fill(labels.version, { version: d.version })}</span>
              <Badge tone={tone[d.type]}>{labels.changeTypes[d.type]}</Badge>
            </p>
            <h2 className="type-h3" id={`${d.slug}-title`}>
              <a className="hover:underline" href={`#${d.slug}`}>
                {d.title}
              </a>
            </h2>
            <p className="text-muted">{d.summary}</p>
            <RichText value={d.body} />
          </article>
        </li>
      ))}
    </ol>
  );
}

function Webinars({
  docs,
  labels,
  locale,
}: {
  docs: WebinarDoc[];
  labels: Labels;
  locale: Locale;
}) {
  return <Grid docs={docs} labels={labels} locale={locale} />;
}

async function load(section: LibraryListSection, locale: Locale): Promise<LibraryDoc[]> {
  const def = COLLECTIONS[section.collection];
  const docs = (await getLibrary(def.type, locale)) as LibraryTypeMap[typeof def.type][];
  return def.kind ? docs.filter((d) => (d as PostDoc).kind === def.kind) : docs;
}

export async function LibraryList({ section, site }: SectionProps<LibraryListSection>) {
  const { locale } = site;
  const labels = site.settings.labels.library;
  const docs = await load(section, locale);
  let body;
  if (!docs.length) {
    body = (
      <div className={cn(cardCls, "flex max-w-3xl flex-col gap-4 p-8")}>
        <h2 className="type-h2">{section.emptyTitle}</h2>
        <p className="type-body-lg text-muted">{section.emptyBody}</p>
        {section.emptyLink ? (
          <p>
            <SmartLink className={textLinkCls} href={section.emptyLink.href}>
              {section.emptyLink.label}{" "}
              <ArrowRight aria-hidden className="size-4 rtl:-scale-x-100" />
            </SmartLink>
          </p>
        ) : null}
      </div>
    );
  } else if (section.collection === "changelog") {
    body = <Timeline docs={docs as ChangelogEntryDoc[]} labels={labels} locale={locale} />;
  } else if (section.collection === "help") {
    body = <Help docs={docs as HelpArticleDoc[]} labels={labels} locale={locale} />;
  } else if (section.collection === "webinars") {
    body = <Webinars docs={docs as WebinarDoc[]} labels={labels} locale={locale} />;
  } else {
    body = <Grid docs={docs} labels={labels} locale={locale} />;
  }
  // Follows the hub hero directly: no second top gap.
  return (
    <SectionShell className="pt-0 md:pt-4" section={section}>
      {body}
    </SectionShell>
  );
}
