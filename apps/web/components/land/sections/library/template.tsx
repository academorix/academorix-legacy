/**
 * A template (`/resources/templates/<slug>`, board LandTemplateDetail): the head (breadcrumb, kind,
 * title, lede, facts, the downloads (Word, Google Docs, PDF) or the note that the files are on their way) beside its pages
 * fanned out; every page as it prints; what is inside (the kit's words, else the template's own
 * headings); how to use it; the same job in Academorix with its screen; more templates; the
 * closing band. The template's text stays in its document; the pages are its printed form.
 */
import { Calendar, CircleInfo, Clock, FileText } from "@gravity-ui/icons";

import { localePath, type Locale } from "@/lib/i18n/locale";
import type {
  CtaSection,
  LibraryKitSection,
  PageDoc,
  SiteSettingsDoc,
  TemplateDoc,
} from "@/lib/marketing/content";
import { fill } from "@/lib/marketing/copy";

import { Checks, More, Picto, Title } from "../../kit/base";
import { Cta } from "../../kit/cta";
import { TemplateCard } from "./cards";
import { CutShot, Picture } from "./cover";
import { pagesLabel, splitSections } from "./data";
import { Band, Crumb, siteOf } from "./entry-parts";
import { formatDate } from "./format";
import { PrintButton } from "./print-button";
import { RichText } from "./rich-text";

/** A heading's first words for a card: the paragraph under it, else its items joined. */
function gist(blocks: TemplateDoc["body"]): string {
  const para = blocks.find((b) => !b.listItem && b.style === "normal");
  const text = (b: TemplateDoc["body"][number]) => b.children.map((c) => c.text).join("");
  if (para) return text(para);
  return blocks
    .filter((b) => b.listItem)
    .slice(0, 3)
    .map(text)
    .join(" · ");
}

/**
 * The download buttons, one per file the template has: Word, Google Docs, PDF (board
 * LandTemplateDetail), else the earlier single file as "Download for {format}". A file in our
 * storage downloads (`?dl=`); the Google Docs link opens Google's "make a copy".
 */
function templateDownloads(
  doc: TemplateDoc,
  t: LibraryKitSection["template"],
): { key: string; href: string; label: string }[] {
  const f = doc.files;
  const words = t.files;
  if (f && words && (f.word || f.googleDocs || f.pdf))
    return [
      ...(f.word ? [{ key: "word", href: `${f.word}?dl=`, label: words.word }] : []),
      ...(f.googleDocs
        ? [{ key: "google-docs", href: f.googleDocs, label: words.googleDocs }]
        : []),
      ...(f.pdf ? [{ key: "pdf", href: `${f.pdf}?dl=`, label: words.pdf }] : []),
    ];
  return doc.fileUrl
    ? [
        {
          key: "file",
          href: `${doc.fileUrl}?dl=`,
          label: fill(t.downloadFor, { format: doc.format }),
        },
      ]
    : [];
}

export function TemplatePage({
  doc,
  kit,
  hub,
  templates,
  settings,
  locale,
  fallbackBand,
}: {
  doc: TemplateDoc;
  kit: LibraryKitSection;
  hub: PageDoc | null;
  templates: TemplateDoc[];
  settings: SiteSettingsDoc;
  locale: Locale;
  fallbackBand: CtaSection | undefined;
}) {
  const labels = settings.labels.library;
  const t = kit.template;
  const extra = kit.templates.find((x) => x.slug === doc.slug);
  const cover = kit.covers.find((c) => c.slug === doc.slug);
  const pages = extra?.pages;
  const pageShots =
    extra?.pageShots ?? (cover?.shot ? [{ _key: "p1", title: doc.title, shot: cover.shot }] : []);
  const inside = extra?.inside ?? {
    title: t.insideTitle,
    titleMark: undefined,
    items: splitSections(doc.body).sections.map((s, i) => ({
      _key: `s${i}`,
      icon: "file" as const,
      title: s.heading.replace(/^\d+\.\s+/, ""),
      body: gist(s.blocks),
    })),
  };
  const more = templates.filter((x) => x.slug !== doc.slug);
  const downloads = templateDownloads(doc, t);
  const site = siteOf(locale, settings);
  const hubBand = hub?.sections.find((s): s is CtaSection => s._type === "cta");

  return (
    <>
      <article aria-labelledby="entry-title">
        <header className="rs-thead">
          <div className="ld-wrap rs-thead-g">
            <div className="flex flex-col items-start gap-5">
              <Crumb
                current={doc.title}
                kind={{ label: kit.words.templates, type: "templates" }}
                kit={kit}
                locale={locale}
              />
              <span className="rs-pill">
                <FileText aria-hidden="true" />
                {kit.words.template} · {doc.category}
              </span>
              <h1 id="entry-title">{doc.title}</h1>
              <p className="ld-lead text-muted">{doc.summary}</p>
              <span className="rs-tfacts">
                {pages ? (
                  <span>
                    <FileText aria-hidden="true" />
                    {extra?.paper
                      ? fill(t.pagesPaper, { pages: pagesLabel(kit, pages), paper: extra.paper })
                      : pagesLabel(kit, pages)}
                  </span>
                ) : null}
                {extra?.time ? (
                  <span>
                    <Clock aria-hidden="true" />
                    {extra.time}
                  </span>
                ) : null}
                <span>
                  <Calendar aria-hidden="true" />
                  <time dateTime={doc.updated}>
                    {fill(t.updated, { date: formatDate(doc.updated, locale) })}
                  </time>
                </span>
              </span>
              {downloads.length ? (
                <span
                  aria-label={t.files?.label}
                  className="flex flex-wrap gap-2.5"
                  role={downloads.length > 1 ? "group" : undefined}
                >
                  {downloads.map((d) => (
                    <Cta
                      key={d.key}
                      href={d.href}
                      size="lg"
                      track="library.template.download"
                      variant="outline"
                    >
                      <FileText aria-hidden="true" />
                      {d.label}
                    </Cta>
                  ))}
                </span>
              ) : (
                <p
                  className="flex max-w-[60ch] items-start gap-2.5 rounded-(--radius-lg) bg-surface p-4 text-sm text-muted shadow-(--surface-shadow)"
                  role="note"
                >
                  <CircleInfo aria-hidden="true" className="mt-0.5 size-4 flex-none text-mark" />
                  {labels.noFileYet}
                </p>
              )}
              <p className="ld-fine text-muted">{t.free}</p>
            </div>
            <div className="rs-fan">
              {extra?.fan ? (
                <Picture shot={extra.fan} sizes="(max-width: 899px) 92vw, 680px" />
              ) : cover?.shot ? (
                <Picture shot={cover.shot} sizes="(max-width: 899px) 92vw, 680px" />
              ) : null}
            </div>
          </div>
        </header>

        {pageShots.length ? (
          <section aria-labelledby="preview-heading" className="ld-sec tight pt-4!" id="preview">
            <div className="ld-wrap">
              <div className="rs-sh">
                <div>
                  <p className="ld-eyebrow">{t.previewEyebrow}</p>
                  <Title id="preview-heading" mark={t.previewMark}>
                    {t.previewTitle}
                  </Title>
                  <p className="ld-body">{t.previewBody}</p>
                </div>
                <PrintButton className="flex-none" label={t.print} />
              </div>
              <div className="rs-desk">
                <ol className={pageShots.length === 1 ? "rs-pages c1" : "rs-pages"}>
                  {pageShots.map((p, i) => (
                    <li key={p._key} className="rs-pg">
                      <Picture shot={p.shot} sizes="(max-width: 767px) 280px, 360px" />
                      <small>{fill(t.pageCaption, { n: i + 1, title: p.title })}</small>
                    </li>
                  ))}
                </ol>
              </div>
            </div>
          </section>
        ) : null}

        {downloads.length ? null : (
          // Until the files are uploaded, the template's own text is the template (the note above
          // says it is below).
          <section aria-label={doc.title} className="ld-sec tight pt-0!" id="text">
            <div className="ld-wrap">
              <div className="rs-text">
                <RichText locale={locale} newTabLabel={labels.opensInNewTab} value={doc.body} />
              </div>
            </div>
          </section>
        )}

        {inside.items.length ? (
          <section aria-labelledby="inside-heading" className="ld-sec tight" id="inside">
            <div className="ld-wrap">
              <div className="rs-sh">
                <div>
                  <p className="ld-eyebrow">{t.insideEyebrow}</p>
                  <Title id="inside-heading" mark={inside.titleMark}>
                    {inside.title}
                  </Title>
                </div>
              </div>
              <ul className="rs-inside">
                {inside.items.map((item) => (
                  <li key={item._key} className="rs-in-i">
                    <Picto icon={item.icon} />
                    <b>{item.title}</b>
                    <p>{item.body}</p>
                  </li>
                ))}
              </ul>
            </div>
          </section>
        ) : null}

        {extra?.how ? (
          <section aria-labelledby="how-heading" className="ld-sec tight pt-0!" id="how">
            <div className="ld-wrap">
              <div className="rs-sh">
                <div>
                  <p className="ld-eyebrow">{t.howEyebrow}</p>
                  <Title id="how-heading" mark={extra.how.titleMark}>
                    {extra.how.title}
                  </Title>
                </div>
                {extra.how.link ? (
                  <More className="flex-none" href={localePath(extra.how.link.href, locale)}>
                    {extra.how.link.label}
                  </More>
                ) : null}
              </div>
              <ol className="rs-how">
                {extra.how.steps.map((s, i) => (
                  <li key={s._key}>
                    <i aria-hidden="true">{i + 1}</i>
                    <b>{s.title}</b>
                    <p>{s.body}</p>
                  </li>
                ))}
              </ol>
            </div>
          </section>
        ) : null}

        {extra?.use ? (
          <section aria-labelledby="use-heading" className="ld-sec alt overflow-hidden" id="use">
            <div className="ld-wrap rs-useit">
              <div className="flex flex-col items-start gap-5">
                <p className="ld-eyebrow">{t.useEyebrow}</p>
                <Title id="use-heading" mark={extra.use.titleMark}>
                  {extra.use.title}
                </Title>
                <p className="ld-body text-muted">{extra.use.body}</p>
                <Checks items={extra.use.checks} />
                <More href={localePath(extra.use.link.href, locale)}>{extra.use.link.label}</More>
              </div>
              <CutShot shot={extra.use.shot} width={900} x={40} y={44} />
            </div>
          </section>
        ) : null}
      </article>

      {more.length ? (
        <section aria-labelledby="more-heading" className="ld-sec tight" id="more">
          <div className="ld-wrap">
            <div className="rs-sh">
              <div>
                <p className="ld-eyebrow">{t.moreEyebrow}</p>
                <Title id="more-heading" mark={t.moreMark}>
                  {t.moreTitle}
                </Title>
              </div>
              <More className="flex-none" href={localePath(t.allTemplates.href, locale)}>
                {t.allTemplates.label}
              </More>
            </div>
            <div className="rs-shelf rs-more3">
              {more.map((m) => (
                <TemplateCard key={m._id} doc={m} kit={kit} locale={locale} />
              ))}
            </div>
          </div>
        </section>
      ) : null}
      <Band band={extra?.band} doc={hub} fallback={hubBand ?? fallbackBand} site={site} />
    </>
  );
}
