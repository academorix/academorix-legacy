/**
 * The library's cards (board LandResources "cards"): a document with its cover (`DocCard`), a
 * template with its first page and formats (`TemplateCard`) and a release with its screen
 * (`ReleaseCard`). The whole card is the link; every word comes from the document or the kit.
 */
import { FileText } from "@gravity-ui/icons";
import { cn } from "@heroui/styles";
import Link from "@/src/components/land/kit/page-link";
import type { ReactNode } from "react";

import { localePath, type Locale } from "@/src/functions/i18n/locale.function";
import {
  libraryPath,
  type ChangelogEntryDoc,
  type LibraryDoc,
  type LibraryKitSection,
  type SiteSettingsDoc,
  type TemplateDoc,
} from "@/src/constants/marketing/content";
import { fill } from "@/src/constants/marketing/copy.constant";

import { Art, Cover, FitShot, Picture } from "./cover";
import { coverOf, kindOf, pagesLabel, taskCount } from "./data";
import { formatDate } from "./format";

type Labels = SiteSettingsDoc["labels"]["library"];

/** Words separated by the small dot. */
export function DotLine({ items, className }: { items: ReactNode[]; className?: string }) {
  const shown = items.filter((x) => x !== null && x !== undefined && x !== "");
  return (
    <span className={cn("rs-meta", className)}>
      {shown.map((x, i) => (
        <span key={i} className="contents">
          {i ? <i aria-hidden="true" className="rs-dot" /> : null}
          <span>{x}</span>
        </span>
      ))}
    </span>
  );
}

/** A template's formats as small chips. */
export function Formats({ formats }: { formats: readonly string[] }) {
  return (
    <span className="rs-formats">
      {formats.map((f) => (
        <span key={f} className="rs-format">
          <FileText aria-hidden="true" />
          {f}
        </span>
      ))}
    </span>
  );
}

/** The meta line of a document on a card: by whom and when, or what it is made of. */
export function cardMeta(
  doc: LibraryDoc,
  kit: LibraryKitSection,
  labels: Labels,
  locale: Locale,
  look: "byline" | "kind",
): ReactNode[] {
  const w = kit.words;
  if (doc._type === "template") {
    const pages = kit.templates.find((t) => t.slug === doc.slug)?.pages;
    return look === "kind"
      ? [w.template, pages ? pagesLabel(kit, pages) : null, w.formats.join(", ")]
      : [w.template, pages ? pagesLabel(kit, pages) : null];
  }
  if (doc._type !== "post") return [];
  if (doc.kind === "guide") {
    const steps = doc.body.filter((b) => b.style === "h2").length;
    const tasks = fill(w.tasks, { count: taskCount(doc) });
    return look === "kind"
      ? [w.playbook, fill(w.steps, { count: steps }), tasks]
      : [doc.author, fill(w.steps, { count: steps }), tasks];
  }
  const read = fill(labels.readingTime, { minutes: doc.readingMinutes });
  return look === "kind"
    ? [w.article, read]
    : [
        doc.author,
        <time key="d" dateTime={doc.publishedAt}>
          {formatDate(doc.publishedAt, locale)}
        </time>,
        read,
      ];
}

/** A post, a guide or a template with its cover: the hub's lead, "More to read", "Keep going". */
export function DocCard({
  doc,
  kit,
  labels,
  locale,
  height,
  horizontal,
  look = "byline",
  summary = true,
  heading: H = "h3",
}: {
  doc: LibraryDoc;
  kit: LibraryKitSection;
  labels: Labels;
  locale: Locale;
  height?: number;
  horizontal?: boolean;
  look?: "byline" | "kind";
  summary?: boolean;
  heading?: "h2" | "h3";
}) {
  const cover = coverOf(kit, doc.slug);
  return (
    <Link
      className={cn("rs-card", horizontal && "h")}
      data-rs-item={kindOf(doc)}
      data-rs-text={`${doc.title} ${doc.summary}`.toLocaleLowerCase()}
      href={localePath(libraryPath(doc), locale)}
    >
      {doc._type === "template" ? (
        <div className="rs-tray" style={height ? { height } : undefined}>
          {cover?.shot ? <Picture shot={cover.shot} /> : null}
        </div>
      ) : (
        <Cover cover={cover} height={height} />
      )}
      <span className="rs-cb">
        <DotLine items={cardMeta(doc, kit, labels, locale, look)} />
        <H className="text-balance">{doc.title}</H>
        {summary ? <p>{doc.summary}</p> : null}
      </span>
    </Link>
  );
}

/** A template on a shelf: its first page, what it is, the formats. */
export function TemplateCard({
  doc,
  kit,
  locale,
}: {
  doc: TemplateDoc;
  kit: LibraryKitSection;
  locale: Locale;
}) {
  const cover = coverOf(kit, doc.slug);
  const pages = kit.templates.find((t) => t.slug === doc.slug)?.pages;
  return (
    <Link
      className="rs-tpl"
      data-rs-item="templates"
      data-rs-text={`${doc.title} ${doc.summary}`.toLocaleLowerCase()}
      href={localePath(libraryPath(doc), locale)}
    >
      <div className="rs-tray">{cover?.shot ? <Picture shot={cover.shot} /> : null}</div>
      <DotLine items={[kit.words.template, pages ? pagesLabel(kit, pages) : null]} />
      <h3>{doc.title}</h3>
      <p>{doc.summary}</p>
      <Formats formats={kit.words.formats} />
    </Link>
  );
}

const CHANGE_CLASS = { new: "rs-kind-new", improved: "rs-kind-imp", fixed: "rs-kind-fix" };

/** A release's change chip: its kind in words, coloured by kind (the word carries it). */
export function ChangeChip({ entry, labels }: { entry: ChangelogEntryDoc; labels: Labels }) {
  return (
    <span className={cn("rs-pill", CHANGE_CLASS[entry.type])}>
      {labels.changeTypes[entry.type]}
    </span>
  );
}

/**
 * A release's screen, whole at its own proportions on a pad that fits it (ACA-2346), or, without
 * one, its illustration on the tray.
 */
export function ReleaseVisual({
  entry,
  kit,
}: {
  entry: ChangelogEntryDoc;
  kit: LibraryKitSection;
}) {
  const extra = kit.releases.find((r) => r.slug === entry.slug);
  if (extra?.shot) return <FitShot shot={extra.shot} />;
  return (
    <div aria-hidden="true" className="rs-cov rs-tray">
      <Art name={extra?.art ?? "news-feed"} />
    </div>
  );
}

/** A release on the hub: its screen, kind, date, title and summary; links to its entry. */
export function ReleaseCard({
  entry,
  kit,
  labels,
  locale,
  href,
}: {
  entry: ChangelogEntryDoc;
  kit: LibraryKitSection;
  labels: Labels;
  locale: Locale;
  href: string;
}) {
  return (
    <Link
      className="rs-rel"
      data-rs-item="whats-new"
      data-rs-text={`${entry.title} ${entry.summary}`.toLocaleLowerCase()}
      href={href}
    >
      <ReleaseVisual entry={entry} kit={kit} />
      <span className="flex items-center gap-2">
        <ChangeChip entry={entry} labels={labels} />
        <span className="rs-meta">
          <time dateTime={entry.date}>{formatDate(entry.date, locale)}</time>
        </span>
      </span>
      <h3>{entry.title}</h3>
      <p>{entry.summary}</p>
    </Link>
  );
}
