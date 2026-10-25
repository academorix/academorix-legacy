/**
 * `/resources/<hub>/<slug>` — one resource-library document (post, guide, case study,
 * template, webinar or help article). Each locale's route file is a two-liner over this.
 */
import { ArrowLeft } from "@gravity-ui/icons";
import { cn } from "@heroui/styles";
import type { Metadata } from "next";
import { stegaClean } from "next-sanity";
import Link from "next/link";
import { notFound } from "next/navigation";

import { TranslationNotice } from "@/components/site/translation-notice";
import { DEFAULT_LOCALE, isLocale, localePath, type Locale } from "@/lib/i18n/locale";
import {
  COLLECTIONS,
  collectionOfHub,
  getLibrary,
  getLibraryEntry,
  getPage,
  getSiteSettings,
  libraryPath,
  type LibraryCollection,
  type LibraryDoc,
  type PostDoc,
} from "@/lib/marketing/content";
import { fill } from "@/lib/marketing/copy";
import { notFoundMetadata, pathMetadata } from "@/lib/marketing/seo";
import { SITE_NAME, absoluteUrl } from "@/lib/marketing/site";

import { Badge } from "../badge";
import { CtaLink } from "../cta-link";
import { Display } from "../display";
import { JsonLd } from "../json-ld";
import { cardCls, textLinkCls } from "../sections/shell";
import { SmartLink } from "../smart-link";
import { formatDate } from "./format";
import { metaLine } from "./list";
import { RichText } from "./rich-text";

type Params = { params: Promise<{ locale: string; slug: string; entry: string }> };

async function load(hub: string, slug: string, locale: Locale) {
  const collection = collectionOfHub(hub);
  if (!collection || !COLLECTIONS[collection].detail) return null;
  const def = COLLECTIONS[collection];
  const doc = await getLibraryEntry(def.type, slug, locale);
  // A guide is not served under /blog (and vice versa).
  if (!doc || (def.kind && (doc as PostDoc).kind !== def.kind)) return null;
  return { collection, doc: doc as LibraryDoc };
}

async function others(collection: LibraryCollection, doc: LibraryDoc, locale: Locale) {
  const def = COLLECTIONS[collection];
  const all = (await getLibrary(def.type, locale)) as LibraryDoc[];
  return all
    .filter((d) => d.slug !== doc.slug && (!def.kind || (d as PostDoc).kind === def.kind))
    .slice(0, 3);
}

async function Actions({ doc, locale }: { doc: LibraryDoc; locale: Locale }) {
  const labels = (await getSiteSettings(locale)).labels.library;
  if (doc._type === "template") {
    return doc.fileUrl ? (
      <div>
        <CtaLink href={`${doc.fileUrl}?dl=`} size="lg">
          {labels.download}
        </CtaLink>
      </div>
    ) : (
      <p className={cn(cardCls, "max-w-[68ch] p-4 text-sm text-muted")} role="note">
        {labels.noFileYet}
      </p>
    );
  }
  if (doc._type === "webinar") {
    const url = doc.status === "recorded" ? doc.recordingUrl : doc.registrationUrl;
    const label = doc.status === "recorded" ? labels.watch : labels.register;
    return (
      <div className="flex flex-col gap-3">
        {doc.hosts?.length ? (
          <p className="text-sm text-muted">
            {labels.hosts}: {doc.hosts.join(", ")}
          </p>
        ) : null}
        {url ? (
          <p>
            <SmartLink
              className={cn(textLinkCls, "text-base")}
              href={url}
              newTabLabel={labels.opensInNewTab}
            >
              {label}
            </SmartLink>
          </p>
        ) : (
          <p>
            <SmartLink className={textLinkCls} href={labels.notify.href}>
              {labels.notify.label}
            </SmartLink>
          </p>
        )}
      </div>
    );
  }
  return null;
}

/** Route exports for `/[locale]/resources/<hub>/<entry>`. Reads the locale from route params. */
export function libraryEntryRoute() {
  return {
    async generateStaticParams({ params }: { params: { locale: string } }) {
      const { locale } = params;
      if (!isLocale(locale)) return [];
      const out: { slug: string; entry: string }[] = [];
      for (const def of Object.values(COLLECTIONS)) {
        if (!def.detail) continue;
        const docs = (await getLibrary(def.type, locale)) as LibraryDoc[];
        for (const d of docs)
          if (!def.kind || (d as PostDoc).kind === def.kind)
            out.push({ slug: def.hub, entry: d.slug });
      }
      return out;
    },

    async generateMetadata({ params }: Params): Promise<Metadata> {
      const { locale, slug, entry } = await params;
      if (!isLocale(locale)) notFound();
      const found = await load(slug, entry, locale);
      if (!found) return notFoundMetadata(locale);
      return pathMetadata(libraryPath(found.doc), found.doc.seo, {
        locale,
        type: found.doc._type === "post" ? "article" : "website",
      });
    },

    async Page({ params }: Params) {
      const { locale, slug, entry } = await params;
      if (!isLocale(locale)) notFound();
      const found = await load(slug, entry, locale);
      if (!found) notFound();
      const { doc, collection } = found;
      const [settings, hub, more] = await Promise.all([
        getSiteSettings(locale),
        getPage("resource", COLLECTIONS[collection].hub, locale),
        others(collection, doc, locale),
      ]);
      const labels = settings.labels.library;
      const hubTitle = hub?.title ?? COLLECTIONS[collection].hub;
      const hubHref = localePath(`/resources/${COLLECTIONS[collection].hub}`, locale);
      const meta = metaLine(doc, labels, locale);
      const updated =
        doc._type === "template" || doc._type === "helpArticle" ? doc.updated : undefined;

      return (
        <>
          {locale !== DEFAULT_LOCALE && doc.translationPending ? (
            <TranslationNotice kind="pending" locale={locale} />
          ) : null}
          <article
            aria-labelledby="entry-title"
            className="px-4 pt-10 pb-16 sm:px-6 md:pt-14 md:pb-24 lg:px-10"
          >
            <div className="mx-auto flex max-w-3xl flex-col gap-8">
              <p>
                <Link className={textLinkCls} href={hubHref}>
                  <ArrowLeft aria-hidden className="size-4 rtl:-scale-x-100" />
                  {fill(labels.backTo, { hub: hubTitle })}
                </Link>
              </p>
              <header className="flex flex-col gap-4">
                <p className="flex flex-wrap gap-x-2 gap-y-1 font-mono text-[11px] tracking-[0.08em] text-muted uppercase">
                  {meta.map((m, i) => (
                    <span key={i}>
                      {i > 0 ? <span aria-hidden>· </span> : null}
                      {m}
                    </span>
                  ))}
                </p>
                {doc._type === "caseStudy" && doc.illustrative ? (
                  <Badge className="self-start" tone="example">
                    {labels.illustrative}
                  </Badge>
                ) : null}
                <Display as="h1" id="entry-title">
                  {doc.title}
                </Display>
                <p className="type-body-lg text-muted">{doc.summary}</p>
                {doc._type === "post" ? (
                  <p className="text-sm text-muted">
                    {fill(labels.byAuthor, { author: doc.author })}
                  </p>
                ) : null}
                {updated ? (
                  <p className="text-sm text-muted">
                    {fill(labels.updatedOn, { date: formatDate(updated, locale) })}
                  </p>
                ) : null}
              </header>
              <Actions doc={doc} locale={locale} />
              {doc._type === "caseStudy" && doc.results?.length ? (
                <section aria-label={labels.results}>
                  <dl className="grid gap-4 sm:grid-cols-3">
                    {doc.results.map((r) => (
                      <div key={r.label} className={cn(cardCls, "flex flex-col gap-1 p-4")}>
                        <dt className="text-sm text-muted">{r.label}</dt>
                        <dd className="type-h2">{r.value}</dd>
                      </div>
                    ))}
                  </dl>
                </section>
              ) : null}
              <RichText value={doc.body} />
            </div>
          </article>

          {more.length ? (
            <section
              aria-labelledby="more-heading"
              className="border-t border-separator px-4 py-14 sm:px-6 lg:px-10"
            >
              <div className="mx-auto flex max-w-7xl flex-col gap-6">
                <h2 className="type-h2" id="more-heading">
                  {fill(labels.moreIn, { hub: hubTitle })}
                </h2>
                <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  {more.map((d) => (
                    <li key={d._id} className={cn(cardCls, "relative flex flex-col gap-2 p-6")}>
                      <h3 className="type-h3">
                        <Link
                          className="after:absolute after:inset-0 focus-visible:outline-none"
                          href={localePath(libraryPath(d), locale)}
                        >
                          {d.title}
                        </Link>
                      </h3>
                      <p className="text-sm text-muted">{d.summary}</p>
                    </li>
                  ))}
                </ul>
              </div>
            </section>
          ) : null}

          {doc._type === "post" || doc._type === "helpArticle" ? (
            <JsonLd
              data={{
                "@context": "https://schema.org",
                "@type": "Article",
                headline: stegaClean(doc.title),
                description: stegaClean(doc.summary),
                inLanguage: locale,
                datePublished: doc._type === "post" ? doc.publishedAt : doc.updated,
                dateModified: doc._type === "post" ? doc.publishedAt : doc.updated,
                author: { "@type": "Organization", name: SITE_NAME },
                publisher: { "@type": "Organization", name: SITE_NAME },
                mainEntityOfPage: absoluteUrl(localePath(libraryPath(doc), locale)),
              }}
            />
          ) : null}
        </>
      );
    },
  };
}
