/**
 * Shared parts of the resource library's presentation: what a card says about a document (its tag
 * and meta line), the link card itself and the change-type chip of the changelog. Every word comes
 * from `siteSettings.labels.library` or the document.
 */
import {
  ArrowRight,
  Calendar,
  CircleArrowUp,
  CirclePlus,
  Clock,
  FileText,
  MapPin,
  Person,
  Wrench,
} from "@gravity-ui/icons";
import { cn } from "@heroui/styles";
import Link from "@/src/components/land/kit/page-link";
import type { ComponentType, SVGProps } from "react";

import { localePath, type Locale } from "@/src/functions/i18n/locale.function";
import {
  libraryPath,
  type ChangeType,
  type LibraryDoc,
  type SiteSettingsDoc,
} from "@/src/constants/marketing/content";
import { fill } from "@/src/constants/marketing/copy.constant";

import { Status } from "#components/land/kit/base";
import { formatDate } from "./format";

export type LibraryLabels = SiteSettingsDoc["labels"]["library"];

type Glyph = ComponentType<SVGProps<SVGSVGElement>>;

/** The meta line of a document as plain words (date, reading time, category…), for the entry page. */
export function metaLine(doc: LibraryDoc, labels: LibraryLabels, locale: Locale): string[] {
  return metaItems(doc, labels, locale).map((m) => m.text);
}

/** The small grey tag at the top of a card: what kind of document it is. */
export function cardTag(doc: LibraryDoc, labels: LibraryLabels): string | null {
  switch (doc._type) {
    case "post":
      return labels.kinds[doc.kind];
    case "caseStudy":
      return doc.academy;
    case "template":
      return doc.category;
    case "webinar":
      return doc.status === "upcoming" ? labels.upcoming : labels.recorded;
    case "helpArticle":
      return labels.helpCategories[doc.category];
    case "changelogEntry":
      return labels.changeTypes[doc.type];
  }
}

/** The meta items under a card, each with its icon (the words always carry the meaning). */
export function metaItems(
  doc: LibraryDoc,
  labels: LibraryLabels,
  locale: Locale,
): { icon: Glyph; text: string; date?: string }[] {
  switch (doc._type) {
    case "post":
      return [
        { icon: Calendar, text: formatDate(doc.publishedAt, locale), date: doc.publishedAt },
        { icon: Clock, text: fill(labels.readingTime, { minutes: doc.readingMinutes }) },
      ];
    case "caseStudy":
      return doc.location ? [{ icon: MapPin, text: doc.location }] : [];
    case "template":
      return [
        { icon: FileText, text: doc.format },
        {
          icon: Calendar,
          text: fill(labels.updatedOn, { date: formatDate(doc.updated, locale) }),
          date: doc.updated,
        },
      ];
    case "webinar":
      return [
        doc.date
          ? { icon: Calendar, text: formatDate(doc.date, locale), date: doc.date }
          : { icon: Calendar, text: labels.dateTbc },
        ...(doc.durationMinutes
          ? [{ icon: Clock, text: fill(labels.duration, { minutes: doc.durationMinutes }) }]
          : []),
        ...(doc.hosts?.length ? [{ icon: Person, text: doc.hosts.join(", ") }] : []),
      ];
    case "helpArticle":
      return [
        {
          icon: Calendar,
          text: fill(labels.updatedOn, { date: formatDate(doc.updated, locale) }),
          date: doc.updated,
        },
      ];
    case "changelogEntry":
      return [
        { icon: Calendar, text: formatDate(doc.date, locale), date: doc.date },
        { icon: FileText, text: fill(labels.version, { version: doc.version }) },
      ];
  }
}

/** A row of meta items with their icons. */
export function Meta({
  items,
  className,
}: {
  items: ReturnType<typeof metaItems>;
  className?: string;
}) {
  if (!items.length) return null;
  return (
    <span className={cn("flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted", className)}>
      {items.map((m) => (
        <span key={m.text} className="inline-flex items-center gap-1.5">
          <m.icon aria-hidden="true" className="size-3.5 flex-none" />
          {m.date ? <time dateTime={m.date}>{m.text}</time> : m.text}
        </span>
      ))}
    </span>
  );
}

/** The small grey tag (a document's kind or category). Words, not a status. */
export function Tag({ children }: { children: string }) {
  return (
    <span className="rounded-[4px] bg-surface-secondary px-2 py-0.5 text-xs font-medium text-muted">
      {children}
    </span>
  );
}

/**
 * One document as a link card: its tag and an arrow, the title, the summary and the meta line.
 * The whole card is the link (`a.ld-feat` carries hover, pressed and focus in land.css).
 */
export function EntryCard({
  doc,
  labels,
  locale,
  heading: H = "h3",
  showTag = true,
}: {
  doc: LibraryDoc;
  labels: LibraryLabels;
  locale: Locale;
  /** The card title's level: `h2` when the list has no heading of its own. */
  heading?: "h2" | "h3";
  /** Hide the tag where the list is already grouped by it (help categories). */
  showTag?: boolean;
}) {
  const tag = showTag ? cardTag(doc, labels) : null;
  const sample = doc._type === "caseStudy" && doc.illustrative;
  const arrow = (
    <ArrowRight aria-hidden="true" className="mt-1 size-4 flex-none text-mark rtl:-scale-x-100" />
  );
  return (
    <Link className="ld-feat w-full gap-3!" href={localePath(libraryPath(doc), locale)}>
      {tag || sample ? (
        <span className="flex w-full items-start justify-between gap-4">
          <span className="flex flex-wrap items-center gap-2">
            {tag ? <Tag>{tag}</Tag> : null}
            {sample ? <Status kind="sample">{labels.illustrative}</Status> : null}
          </span>
          {arrow}
        </span>
      ) : null}
      {tag || sample ? (
        <H className="ld-h3 text-balance">{doc.title}</H>
      ) : (
        // No tag row: the arrow sits beside the title.
        <span className="flex w-full items-start justify-between gap-4">
          <H className="ld-h3 text-balance">{doc.title}</H>
          {arrow}
        </span>
      )}
      <p className="ld-small">{doc.summary}</p>
      <Meta className="mt-auto pt-1" items={metaItems(doc, labels, locale)} />
    </Link>
  );
}

/** Cards in the marketing grid (two or three columns, one on a phone). */
export function EntryGrid({
  docs,
  labels,
  locale,
  heading,
  showTag,
  columns = 3,
}: {
  docs: readonly LibraryDoc[];
  labels: LibraryLabels;
  locale: Locale;
  heading?: "h2" | "h3";
  showTag?: boolean;
  columns?: 2 | 3;
}) {
  return (
    <ul className={cn("ld-fgrid", columns === 2 && "c2")}>
      {docs.map((d) => (
        <li key={d._id} className="flex min-w-0">
          <EntryCard doc={d} heading={heading} labels={labels} locale={locale} showTag={showTag} />
        </li>
      ))}
    </ul>
  );
}

const CHANGE: Record<ChangeType, { icon: Glyph; tone: string }> = {
  new: { icon: CirclePlus, tone: "new" },
  improved: { icon: CircleArrowUp, tone: "ok" },
  fixed: { icon: Wrench, tone: "" },
};

/** What kind of change a changelog entry is: an icon and its word on the status chip. */
export function ChangeChip({ type, labels }: { type: ChangeType; labels: LibraryLabels }) {
  const c = CHANGE[type];
  return (
    <span className={cn("ld-st self-start", c.tone)}>
      <c.icon aria-hidden="true" />
      {labels.changeTypes[type]}
    </span>
  );
}
