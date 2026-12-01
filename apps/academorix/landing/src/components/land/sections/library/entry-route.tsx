/**
 * `/resources/<hub>/<slug>` — one resource-library document in the 2026-11 design (canvas v43):
 * an article (`./article.tsx`, board LandArticle), a playbook (`./playbook.tsx`, LandPlaybook) or
 * a template (`./template.tsx`, LandTemplateDetail), each reading its cover and extras from the
 * `libraryKit` on `/resources`. The route file is a few lines over this.
 *
 * Keeps what the earlier page did: metadata with the document's locales, the "translation
 * pending" notice where the English document stands in, the template download (or the note that
 * the file is on its way), the webinar's register / recording link, the case study's results,
 * "More in <hub>" and Article JSON-LD for posts and help articles. The locale comes from the
 * route's `[locale]` segment. Case studies, webinars and help articles have no page here any more
 * (`detail: false` in `collections.ts`; next.config.mjs redirects their addresses); their branches
 * below stay for when a collection returns. "Back to" leads to the type's own index, or to its
 * shelf on `/resources` while it has fewer than six items.
 */
import { ArrowLeft, CircleInfo, Person } from "@gravity-ui/icons";
import { buttonVariants } from "@heroui/styles";
import type { Metadata } from "next";
import { stegaClean } from "next-sanity";
import Link from "@/src/components/land/kit/page-link";
import { notFound } from "next/navigation";

import {
  DEFAULT_LOCALE,
  isLocale,
  localePath,
  type Locale,
} from "@/src/functions/i18n/locale.function";
import {
  COLLECTIONS,
  collectionOfHub,
  getLibrary,
  getLibraryEntry,
  getPage,
  getSiteSettings,
  libraryPath,
  type LibraryCollection,
  type CtaSection,
  type LibraryDoc,
  type PostDoc,
  type TemplateDoc,
} from "@/src/constants/marketing/content";
import {
  hubHref as listHref,
  itemsOf,
} from "@/src/constants/marketing/content/collections.constant";
import { fill } from "@/src/constants/marketing/copy.constant";
import { libraryLocales, pathMetadata } from "@/src/functions/marketing/seo.function";
import { SITE_NAME, absoluteUrl } from "@/src/functions/marketing/site.function";

import { More, Section, Status, Title } from "#components/land/kit/base";
import { Actions, Cta } from "#components/land/kit/cta";
import { CtaBand } from "../core";
import { JsonLd } from "#components/land/util/json-ld";
import { SmartLink } from "#components/land/util/smart-link";
import { TranslationNotice } from "#components/land/util/translation-notice";
import { ArticlePage } from "./article";
import { libraryIndex, loadHub, kitOf } from "./data";
import { EntryGrid, Meta, Tag, cardTag, metaItems, type LibraryLabels } from "./parts";
import { PlaybookPage } from "./playbook";
import { TemplatePage } from "./template";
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

/** The collection's items: how many (its index or its shelf on the hub) and three others. */
async function siblings(collection: LibraryCollection, doc: LibraryDoc, locale: Locale) {
  const all = itemsOf(
    collection,
    (await getLibrary(COLLECTIONS[collection].type, locale)) as LibraryDoc[],
  );
  return { count: all.length, more: all.filter((d) => d.slug !== doc.slug).slice(0, 3) };
}

/** What a template or a webinar lets you do: download, register, watch; or the note why not yet. */
function EntryActions({ doc, labels }: { doc: LibraryDoc; labels: LibraryLabels }) {
  if (doc._type === "template") {
    // The template page (template.tsx) draws a button per format; this fallback offers one file.
    const file = doc.files?.word ?? doc.files?.pdf ?? doc.fileUrl;
    return file ? (
      <Actions>
        <Cta href={`${file}?dl=`} size="lg" track="library.template.download">
          {labels.download}
        </Cta>
      </Actions>
    ) : (
      <p
        className="flex max-w-[60ch] items-start gap-2.5 rounded-(--radius-lg) bg-surface p-4 text-sm text-muted shadow-(--surface-shadow)"
        role="note"
      >
        <CircleInfo aria-hidden="true" className="mt-0.5 size-4 flex-none text-mark" />
        {labels.noFileYet}
      </p>
    );
  }
  if (doc._type === "webinar") {
    const url = doc.status === "recorded" ? doc.recordingUrl : doc.registrationUrl;
    const label = doc.status === "recorded" ? labels.watch : labels.register;
    return url ? (
      <Actions>
        <SmartLink
          className={String(buttonVariants({ variant: "secondary", size: "lg" }))}
          href={url}
          newTabLabel={labels.opensInNewTab}
        >
          {label}
        </SmartLink>
      </Actions>
    ) : (
      <More href={labels.notify.href}>{labels.notify.label}</More>
    );
  }
  return null;
}

export function libraryEntryRoute() {
  return {
    /** Documents with a page of their own: not the changelog, a withdrawn collection or help. */
    async generateStaticParams({ params }: { params: { locale: string } }) {
      const locale = isLocale(params?.locale) ? params.locale : DEFAULT_LOCALE;
      const out: { slug: string; entry: string }[] = [];
      for (const [collection, def] of Object.entries(COLLECTIONS) as [
        LibraryCollection,
        (typeof COLLECTIONS)[LibraryCollection],
      ][]) {
        if (!def.detail) continue;
        const docs = (await getLibrary(def.type, locale)) as LibraryDoc[];
        for (const d of itemsOf(collection, docs)) out.push({ slug: def.hub, entry: d.slug });
      }
      return out;
    },

    async generateMetadata({ params }: Params): Promise<Metadata> {
      const { locale, slug, entry } = await params;
      if (!isLocale(locale)) notFound();
      const found = await load(slug, entry, locale);
      if (!found) return {};
      return pathMetadata(libraryPath(found.doc), found.doc.seo, {
        locale,
        type: found.doc._type === "post" ? "article" : "website",
        doc: found.doc,
        alternateLocales: await libraryLocales(found.doc),
      });
    },

    async Page({ params }: Params) {
      const { locale, slug, entry } = await params;
      if (!isLocale(locale)) notFound();
      const found = await load(slug, entry, locale);
      if (!found) notFound();
      const { doc, collection } = found;
      const [settings, hub, { count, more }] = await Promise.all([
        getSiteSettings(locale),
        getPage("resource", COLLECTIONS[collection].hub, locale),
        siblings(collection, doc, locale),
      ]);
      const labels = settings.labels.library;
      const hubTitle = hub?.title ?? COLLECTIONS[collection].hub;
      // Its own index from six items, else its shelf on /resources (PAGE-TYPES section 6).
      const hubHref = localePath(listHref(collection, count), locale);
      const tag = cardTag(doc, labels);
      // The hub's closing band (its words live in the hub's document) closes the entry too.
      const hubCta = hub?.sections.find((s): s is CtaSection => s._type === "cta");
      const jsonLd =
        doc._type === "post" || doc._type === "helpArticle" ? (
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
        ) : null;
      const notice =
        locale !== DEFAULT_LOCALE && doc.translationPending ? (
          <TranslationNotice kind="pending" locale={locale} />
        ) : null;

      // The boards' pages: an article, a playbook, a template (canvas v43).
      const [resourcesPage, index] = await Promise.all([loadHub(locale), libraryIndex(locale)]);
      const kit = kitOf(resourcesPage?.sections);
      if (kit && (doc._type === "post" || doc._type === "template")) {
        const common = { kit, hub: resourcesPage, settings, locale, fallbackBand: hubCta };
        return (
          <>
            {notice}
            {doc._type === "template" ? (
              <TemplatePage
                {...common}
                doc={doc}
                templates={
                  [...index.values()].filter((d) => d._type === "template") as TemplateDoc[]
                }
              />
            ) : doc.kind === "guide" ? (
              <PlaybookPage {...common} doc={doc} index={index} />
            ) : (
              <ArticlePage {...common} doc={doc} index={index} />
            )}
            {jsonLd}
          </>
        );
      }

      const meta = [
        ...(doc._type === "post"
          ? [{ icon: Person, text: fill(labels.byAuthor, { author: doc.author }) }]
          : []),
        ...metaItems(doc, labels, locale),
      ];

      return (
        <>
          {notice}
          <article aria-labelledby="entry-title">
            <header className="ld-hero">
              <div className="ld-wrap">
                <div className="flex max-w-[46rem] flex-col items-start gap-6">
                  <Link
                    className="inline-flex min-h-8 items-center gap-1.5 rounded-[2px] text-sm font-medium text-muted hover:text-foreground active:opacity-80 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
                    href={hubHref}
                  >
                    <ArrowLeft aria-hidden="true" className="size-4 text-mark rtl:-scale-x-100" />
                    {fill(labels.backTo, { hub: hubTitle })}
                  </Link>
                  {tag || (doc._type === "caseStudy" && doc.illustrative) ? (
                    <span className="flex flex-wrap items-center gap-2">
                      {tag ? <Tag>{tag}</Tag> : null}
                      {doc._type === "caseStudy" && doc.illustrative ? (
                        <Status kind="sample">{labels.illustrative}</Status>
                      ) : null}
                    </span>
                  ) : null}
                  <Title as="h1" className="text-balance" id="entry-title" size="h1">
                    {doc.title}
                  </Title>
                  <p className="ld-lead text-muted">{doc.summary}</p>
                  <Meta items={meta} />
                  <EntryActions doc={doc} labels={labels} />
                </div>
              </div>
            </header>

            <div className="ld-sec tight">
              <div className="ld-wrap flex flex-col gap-10">
                {doc._type === "caseStudy" && doc.results?.length ? (
                  <section aria-label={labels.results}>
                    <dl className="ld-stats">
                      {doc.results.map((r) => (
                        <div key={r.label} className="ld-stat">
                          <dt className="ld-small order-2 text-muted">{r.label}</dt>
                          <dd className="ld-stat-v order-1">{r.value}</dd>
                        </div>
                      ))}
                    </dl>
                  </section>
                ) : null}
                <RichText locale={locale} newTabLabel={labels.opensInNewTab} value={doc.body} />
              </div>
            </div>
          </article>

          {more.length ? (
            <Section head={false} id="more" tone="muted">
              <Title className="mb-(--ld-head-gap)" id="more-heading" size="h2">
                {fill(labels.moreIn, { hub: hubTitle })}
              </Title>
              <EntryGrid docs={more} heading="h3" labels={labels} locale={locale} />
            </Section>
          ) : null}

          {hubCta && hub ? (
            <CtaBand
              doc={hub}
              section={hubCta}
              site={{
                locale,
                settings,
                plans: [],
                trialBand: null,
                priceNote: null,
                sportNames: {},
              }}
            />
          ) : null}

          {jsonLd}
        </>
      );
    },
  };
}
