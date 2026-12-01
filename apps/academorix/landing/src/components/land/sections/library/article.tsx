/**
 * An article (`/resources/blog/<slug>`, board LandArticle): the reading bar, breadcrumb, subject,
 * title, lede and byline, the cover, then three columns: the contents (with the section being read
 * and the time left), the text (with the article's figure, quote, checklist and template card from
 * the kit) and the share rail; after it: filed under, the author, "Was this useful?", the related
 * cards, the academy letter and the closing band. View counts are not shown (PAGE-TYPES 6: only
 * from 500 real views, which needs analytics this page does not read).
 */
import { Clock } from "@gravity-ui/icons";
import { Fragment } from "react";

import { localePath, type Locale } from "@/src/functions/i18n/locale.function";
import {
  libraryPath,
  type ArticleInsert,
  type CtaSection,
  type LibraryDoc,
  type LibraryKitSection,
  type PageDoc,
  type PostDoc,
  type SiteSettingsDoc,
  type TemplateDoc,
} from "@/src/constants/marketing/content";
import { fill } from "@/src/constants/marketing/copy.constant";
import { absoluteUrl } from "@/src/functions/marketing/site.function";

import { Bars, More } from "#components/land/kit/base";
import { ReadingBar, Contents, Share, Useful } from "./article-client";
import { DotLine, Formats } from "./cards";
import { Cover, CutShot, Picture } from "./cover";
import { coverOf, pagesLabel, sectionId, splitSections, wordCount } from "./data";
import { Band, Crumb, Letter, Related, siteOf } from "./entry-parts";
import { formatDate } from "./format";
import { RichText } from "./rich-text";

type Labels = SiteSettingsDoc["labels"]["library"];

function Insert({
  insert,
  kit,
  index,
  locale,
}: {
  insert: ArticleInsert;
  kit: LibraryKitSection;
  index: Map<string, LibraryDoc>;
  locale: Locale;
}) {
  const a = kit.article;
  switch (insert.kind) {
    case "shot":
      return (
        <figure className="rs-afig">
          <CutShot shot={insert.shot} width={640} x={40} y={40} />
          {insert.captionTitle || insert.shot.caption ? (
            <figcaption className="rs-cap">
              {insert.captionTitle ? <b>{insert.captionTitle}</b> : null}
              {insert.shot.caption ? <span>{insert.shot.caption}</span> : null}
            </figcaption>
          ) : null}
        </figure>
      );
    case "quote":
      return (
        <figure className="rs-pull">
          <blockquote>{insert.text}</blockquote>
          {insert.by ? <figcaption>{insert.by}</figcaption> : null}
        </figure>
      );
    case "checklist":
      return (
        <aside aria-labelledby={`${insert._key}-t`} className="rs-callout">
          <span className="rs-kicker">{a.checklist}</span>
          <p className="rs-ct" id={`${insert._key}-t`}>
            {insert.title}
          </p>
          <ul>
            {insert.items.map((item) => (
              <li key={item}>
                <span aria-hidden="true" className="rs-box" />
                <span>{item}</span>
              </li>
            ))}
          </ul>
        </aside>
      );
    case "template": {
      const t = index.get(insert.template) as TemplateDoc | undefined;
      if (!t) return null;
      const extra = kit.templates.find((x) => x.slug === t.slug);
      const art = extra?.card ?? coverOf(kit, t.slug)?.shot;
      const pages = extra?.pages;
      return (
        <aside aria-labelledby={`${insert._key}-t`} className="rs-use">
          <div aria-hidden="true" className="rs-use-art">
            {art ? <Picture shot={art} /> : null}
          </div>
          <div className="flex flex-col items-start gap-2.5 py-6">
            <span className="rs-kicker">{a.useTemplate}</span>
            <h3 id={`${insert._key}-t`}>{t.title}</h3>
            <p>{insert.body}</p>
            <span className="flex flex-wrap items-center gap-4">
              <Formats formats={kit.words.formats} />
              <More href={localePath(libraryPath(t), locale)}>{a.preview}</More>
            </span>
            {pages ? <span className="sr-only">{pagesLabel(kit, pages)}</span> : null}
          </div>
        </aside>
      );
    }
  }
}

export function ArticlePage({
  doc,
  kit,
  hub,
  index,
  settings,
  locale,
  fallbackBand,
}: {
  doc: PostDoc;
  kit: LibraryKitSection;
  hub: PageDoc | null;
  index: Map<string, LibraryDoc>;
  settings: SiteSettingsDoc;
  locale: Locale;
  fallbackBand: CtaSection | undefined;
}) {
  const labels: Labels = settings.labels.library;
  const a = kit.article;
  const cover = coverOf(kit, doc.slug);
  const extra = kit.articles.find((x) => x.slug === doc.slug);
  const { intro, sections } = splitSections(doc.body);
  const inserts = (after: number) =>
    (extra?.inserts ?? [])
      .filter((i) => i.after === after)
      .map((i) => <Insert key={i._key} index={index} insert={i} kit={kit} locale={locale} />);
  const url = absoluteUrl(localePath(libraryPath(doc), locale));
  const minutes = Math.max(doc.readingMinutes, Math.ceil(wordCount(doc.body) / 220));
  const share = {
    share: a.share,
    shareLabel: a.shareLabel,
    copyLink: a.copyLink,
    copied: a.copied,
    whatsapp: a.whatsapp,
    x: a.x,
    linkedin: a.linkedin,
    email: a.email,
  };
  const others = [...index.values()].filter(
    (d) => d.slug !== doc.slug && (d._type === "post" || d._type === "template"),
  );
  const related = extra?.related ?? {
    eyebrow: undefined,
    title: fill(labels.moreIn, { hub: kit.words.resources }),
    items: others.slice(0, 3).map((d) => d.slug),
  };
  const site = siteOf(locale, settings);
  const hubBand = hub?.sections.find((s): s is CtaSection => s._type === "cta");
  return (
    <>
      <ReadingBar label={a.readingProgress} />
      <article aria-labelledby="entry-title">
        <header className="rs-ahead">
          <div className="ld-wrap">
            <Crumb
              current={cover?.category ?? doc.title}
              kind={{ label: kit.words.articles, type: "articles" }}
              kit={kit}
              locale={locale}
            />
            {cover?.category ? <span className="rs-pill">{cover.category}</span> : null}
            <h1 id="entry-title">{doc.title}</h1>
            <p className="rs-dek">{doc.summary}</p>
            <div className="rs-byline">
              <span aria-hidden="true" className="rs-mark">
                <Bars size="sm" />
              </span>
              <span>
                <b>{doc.author}</b>
                <DotLine
                  items={[
                    a.team,
                    <time key="d" dateTime={doc.publishedAt}>
                      {formatDate(doc.publishedAt, locale)}
                    </time>,
                    <span key="r" className="inline-flex items-center gap-1.5">
                      <Clock aria-hidden="true" />
                      {fill(labels.readingTime, { minutes: doc.readingMinutes })}
                    </span>,
                  ]}
                />
              </span>
            </div>
          </div>
        </header>
        <div className="rs-acov">
          <div className="ld-wrap">
            <Cover cover={cover} />
          </div>
        </div>
        <div className="rs-abody">
          <div className="rs-agrid">
            {sections.length ? (
              <Contents
                items={sections.map((s, i) => ({ id: sectionId(i), label: s.heading }))}
                minutes={minutes}
                now={a.contentsNow}
                progress={a.progress}
                title={a.contents}
              />
            ) : (
              <span />
            )}
            <div className="rs-prose" id="rs-article">
              {intro.length ? (
                <div className="rs-lede">
                  <RichText locale={locale} newTabLabel={labels.opensInNewTab} value={intro} />
                </div>
              ) : null}
              {inserts(0)}
              {sections.map((s, i) => (
                <Fragment key={sectionId(i)}>
                  <h2 id={sectionId(i)}>
                    {extra?.steps ? <small>{fill(a.step, { n: i + 1 })}</small> : null}
                    {s.heading}
                  </h2>
                  {s.blocks.length ? (
                    <RichText locale={locale} newTabLabel={labels.opensInNewTab} value={s.blocks} />
                  ) : null}
                  {inserts(i + 1)}
                </Fragment>
              ))}
            </div>
            <Share title={doc.title} url={url} variant="rail" words={share} />
          </div>
        </div>
        <section aria-label={a.useful} className="rs-after">
          <div className="rs-aend">
            <span className="rs-sp" />
            <div className="flex flex-col gap-6">
              {cover?.tags?.length ? (
                <div className="rs-tags">
                  <span className="ld-small text-muted">{a.filedUnder}</span>
                  {cover.tags.map((t) => (
                    <span key={t} className="ld-chip">
                      {t}
                    </span>
                  ))}
                </div>
              ) : null}
              <div className="rs-author">
                <span
                  aria-hidden="true"
                  className="rs-mark lg"
                  style={{ ["--sz" as string]: "72px" }}
                >
                  <Bars size="sm" />
                </span>
                <div className="flex flex-col items-start gap-2">
                  <span className="flex flex-wrap items-center gap-2">
                    <b>{doc.author}</b>
                    <span className="rs-pill n">{a.team}</span>
                  </span>
                  <p>{a.authorBio}</p>
                </div>
              </div>
              <Useful words={a} />
            </div>
            <span className="rs-sp" />
          </div>
        </section>
      </article>
      <Share title={doc.title} url={url} variant="bar" words={share} />
      <Related index={index} kit={kit} labels={labels} locale={locale} related={related} />
      <Letter hub={hub} site={site} />
      <Band band={extra?.band} doc={hub} fallback={hubBand ?? fallbackBand} site={site} />
    </>
  );
}
