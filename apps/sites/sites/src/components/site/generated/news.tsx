import {
  NEWS_SLUG,
  type PublicNewsPostWire,
  type PublicProgrammesSection,
  type PublicTrialsSection,
  type SiteLink as SiteLinkValue,
} from "@academorix/domain";
import type { Metadata } from "next";
import { notFound } from "next/navigation";

import {
  generatedAlternates,
  generatedLocales,
  generatedUrl,
} from "@/src/functions/generated-pages.function";
import { breadcrumbLd, organizationId } from "@/src/functions/ld.function";
import { ogLocale, shareCardUrl, shareImage, siteOrigin } from "@/src/functions/seo.function";
import { siteIndexable } from "@/src/functions/site.function";
import { siteImageSrc } from "@/src/functions/site-image.function";
import { httpsUrl } from "@/src/functions/site-url.function";
import { fill, wordsFor } from "@/src/functions/words.function";
import { tx } from "@/src/functions/v2-view.function";

import { t, type SiteCtx } from "../ctx";
import { Ic } from "../icons";
import { Btn, hrefIn, SiteNavLink, Unavailable } from "../kit";
import { getNewsPost } from "../news/api";
import { CopyLink } from "../news/copy-link";
import { AuthorLine, PostBody, PostCard, Shot, TopicLine } from "../news/parts";
import { AcademyShell, generatedCtx } from "../page";
import { NewsSection } from "../sections/news";
import type { GeneratedInput, GeneratedPage } from "./types";

/*
 * News pages (canvas SiteNews, SiteNewsPost; SitesMap "News · Authored · /news"):
 *
 *   /news          only when the academy wrote no page there: the news list (the `all` news
 *                  section) and the brand band. A /news page the academy wrote always wins.
 *   /news/<slug>   one live post: the trail (Home, News, the post), topic and date, the title, the
 *                  author line with the official photo, the cover, the post's words with its
 *                  pictures and captions, its buttons, "Share this post" (copy the link, email),
 *                  then "Keep reading" (three more). No such live post: 404. The API down: the
 *                  page says the news is not available, never a 500.
 *
 * JSON-LD: the breadcrumb, and a NewsArticle only when it is complete (title, date, cover picture
 * and a shown author). The posts come from `GET /sites/news/post`; nothing here is a person's
 * data beyond a shown staff author's name, role and approved photo.
 */

const POST = /^\/news\/([a-z0-9](?:[a-z0-9-]{0,78}[a-z0-9])?)$/;

const slugOf = (path: string): string | null => {
  const m = POST.exec(path);
  return m && NEWS_SLUG.test(m[1]!) ? m[1]! : null;
};

const ctxFor = (input: GeneratedInput, path: string, title: string) =>
  generatedCtx({
    found: input.found,
    path,
    title: { [input.locale]: title },
    locale: input.locale,
    fallback: input.fallback,
    languages: generatedLocales(input.found.v2),
    live: input.live,
    now: input.now,
    query: input.query,
  });

/** The academy's booking and register links (the trials and programmes sections' own). */
function handOffs(ctx: SiteCtx): { book: SiteLinkValue | null; register: SiteLinkValue | null } {
  const sections = ctx.doc.pages.flatMap((p) => p.sections);
  const book =
    sections.find((s): s is PublicTrialsSection => s.kind === "trials" && !!(s as PublicTrialsSection).booking)
      ?.booking ?? null;
  const register =
    sections.find(
      (s): s is PublicProgrammesSection =>
        s.kind === "programmes" && !!(s as PublicProgrammesSection).register,
    )?.register ?? null;
  return { book, register };
}

/** The brand band: "Ready for a first session?" with Book a free trial and Register. */
function BrandBand({ ctx }: { ctx: SiteCtx }) {
  const c = ctx.words.news;
  const { book, register } = handOffs(ctx);
  if (!book && !register) return null;
  return (
    <section aria-labelledby="cta-h" className="st-sec st-cta st-sec-brand">
      <div className="st-wrap">
        <div className="st-cta-words">
          <h2 className="st-h2" id="cta-h">
            {c.ctaTitle}
          </h2>
          <p className="st-lead">{c.ctaBody}</p>
        </div>
        <div className="st-actions" data-st-primary="">
          {book ? (
            <Btn ctx={ctx} link={book}>
              {c.bookTrial}
            </Btn>
          ) : null}
          <Btn ctx={ctx} link={register} look={book ? "ghost" : "fill"} />
        </div>
      </div>
    </section>
  );
}

function listPage(input: GeneratedInput) {
  const w = wordsFor(input.found.words, input.locale).news;
  const ctx = ctxFor(input, "/news", w.eyebrow);
  const origin = siteOrigin(input.found.primaryHost);
  const crumbs = [
    { name: w.home, url: generatedUrl(origin, input.found.v2, "/", input.locale) },
    { name: w.eyebrow, url: generatedUrl(origin, input.found.v2, "/news", input.locale) },
  ];
  return (
    <AcademyShell ctx={ctx} ld={[breadcrumbLd(crumbs)]}>
      <NewsSection first ctx={ctx} s={{ id: "news", kind: "news", show: "all" }} />
      <BrandBand ctx={ctx} />
    </AcademyShell>
  );
}

function articleLd(
  ctx: SiteCtx,
  data: PublicNewsPostWire,
  url: string,
  origin: string,
): object | null {
  const p = data.post;
  const headline = t(ctx, p.title);
  const author = p.author ? t(ctx, p.author.name) : "";
  // Only when complete: a title, a date, a picture and a shown author.
  if (!headline || !p.publishedAt || !p.cover || !author) return null;
  return {
    "@context": "https://schema.org",
    "@type": "NewsArticle",
    headline: headline.slice(0, 110),
    datePublished: p.publishedAt,
    image: [`${origin}${siteImageSrc(p.cover.key, 1600)}`],
    author: [{ "@type": "Person", name: author }],
    publisher: { "@id": organizationId(origin) },
    mainEntityOfPage: url,
    inLanguage: ctx.locale,
  };
}

async function PostPage({ input, slug }: { input: GeneratedInput; slug: string }) {
  const w = wordsFor(input.found.words, input.locale).news;
  const data = await getNewsPost(slug);
  if (data === "missing") notFound();
  const path = `/news/${slug}`;
  const title = data ? tx(data.post.title, input.locale, input.fallback) : w.eyebrow;
  const ctx = ctxFor(input, path, title);
  const origin = siteOrigin(input.found.primaryHost);
  const url = generatedUrl(origin, input.found.v2, path, input.locale);
  const crumbs = [
    { name: w.home, url: generatedUrl(origin, input.found.v2, "/", input.locale) },
    { name: w.eyebrow, url: generatedUrl(origin, input.found.v2, "/news", input.locale) },
    { name: title, url },
  ];
  const trail = (
    <nav aria-label={w.crumbs} className="st-crumbs">
      <SiteNavLink ctx={ctx} href={hrefIn(ctx, "/")}>{w.home}</SiteNavLink>
      <Ic name="chevronEnd" size={14} />
      <SiteNavLink ctx={ctx} href={hrefIn(ctx, "/news")}>{w.eyebrow}</SiteNavLink>
      <Ic name="chevronEnd" size={14} />
      <span aria-current="page">{title}</span>
    </nav>
  );
  if (!data)
    return (
      <AcademyShell ctx={ctx} ld={[]}>
        <section className="st-sec st-tight">
          <div className="st-wrap">
            {trail}
            <Unavailable ctx={ctx} />
          </div>
        </section>
      </AcademyShell>
    );
  const p = data.post;
  const body = tx(p.body, input.locale, input.fallback);
  const article = articleLd(ctx, data, url, origin);
  const mail = `mailto:?subject=${encodeURIComponent(title)}&body=${encodeURIComponent(url)}`;
  return (
    <AcademyShell ctx={ctx} ld={[breadcrumbLd(crumbs), ...(article ? [article] : [])]}>
      <section className="st-sec st-tight">
        <div className="st-wrap">
          {trail}
          <div className="w4-prose w9-nhead">
            <TopicLine ctx={ctx} post={p} timeZone={data.timeZone} />
            <h1 className="st-h1 w9-nfeat-h">{title}</h1>
            <AuthorLine
              author={p.author}
              ctx={ctx}
              minutes={p.readMinutes}
              publishedAt={p.publishedAt}
              timeZone={data.timeZone}
            />
          </div>
        </div>
      </section>
      {p.cover ? (
        <div className="st-wrap">
          <Shot priority ctx={ctx} height={460} img={p.cover} sizes="(max-width: 1240px) 100vw, 1200px" />
        </div>
      ) : null}
      <section className="st-sec">
        <div className="st-wrap">
          <article className="w4-prose">
            <PostBody body={body} ctx={ctx} images={p.images} />
            {p.links.length ? (
              <div className="st-actions" data-st-primary="">
                {p.links.map((l, i) => (
                  <Btn key={l.href + i} ctx={ctx} link={l} look={i === 0 ? "fill" : "ghost"} />
                ))}
              </div>
            ) : null}
            <div className="w4-share">
              <span className="st-small">{w.share}</span>
              <CopyLink
                done={w.copied}
                href={hrefIn(ctx, path)}
                icon={
                  <Ic>
                    <rect height="12" rx="1" width="12" x="8" y="8" />
                    <path d="M4 16V4h12" />
                  </Ic>
                }
                label={w.copyLink}
              />
              <a className="st-link" href={mail}>
                <Ic>
                  <path d="M3 5h18v14H3z" />
                  <path d="M3 6l9 7 9-7" />
                </Ic>
                {w.email}
              </a>
            </div>
          </article>
        </div>
      </section>
      {data.more.length ? (
        <section aria-labelledby="k-h" className="st-sec st-sec-alt">
          <div className="st-wrap">
            <div className="st-sec-h">
              <span className="st-eyebrow">{w.keepReadingEyebrow}</span>
              <h2 className="st-h2" id="k-h">
                {w.keepReading}
              </h2>
            </div>
            <div className="w4-news w9-nlist">
              {data.more.map((m) => (
                <PostCard key={m.slug} ctx={ctx} post={m} timeZone={data.timeZone} />
              ))}
            </div>
          </div>
        </section>
      ) : null}
    </AcademyShell>
  );
}

async function postMetadata(input: GeneratedInput, slug: string): Promise<Metadata | null> {
  const data = await getNewsPost(slug);
  if (!data || data === "missing") return null;
  return metadataFor(input, `/news/${slug}`, tx(data.post.title, input.locale, input.fallback), {
    about: tx(data.post.excerpt, input.locale, input.fallback),
    type: "article",
  });
}

function metadataFor(
  input: GeneratedInput,
  path: string,
  name: string,
  o: { about: string; type: "website" | "article" },
): Metadata {
  const { found, locale } = input;
  const doc = found.v2;
  const origin = siteOrigin(found.primaryHost);
  const url = generatedUrl(origin, doc, path, locale);
  const title = `${name} · ${found.academy.name}`;
  const about = o.about || undefined;
  const image = shareImage({
    ogImageKey: doc.seo.ogImageKey,
    ogImage: httpsUrl(doc.seo.ogImage),
    generated: shareCardUrl({ origin, path, locale, publishedAt: found.publishedAt }),
    origin,
  });
  return {
    metadataBase: new URL(origin),
    title,
    description: about,
    robots: doc.seo.noIndex || !siteIndexable() ? { index: false, follow: false } : undefined,
    alternates: { canonical: url, languages: generatedAlternates(origin, doc, path) },
    openGraph: {
      type: o.type,
      title,
      description: about,
      siteName: found.academy.name,
      locale: ogLocale(locale, found.academy.country),
      url,
      images: [{ url: image.url, width: image.width, height: image.height }],
    },
    twitter: { card: image.card, title, description: about, images: [image.url] },
  };
}

export const newsPage: GeneratedPage = {
  kind: "news",
  matches: (path) => path === "/news" || slugOf(path) !== null,
  needsLive: false,
  render(input) {
    if (!input.found.v2.locales.includes(input.locale)) return null;
    if (input.path === "/news") return listPage(input);
    const slug = slugOf(input.path);
    return slug ? <PostPage input={input} slug={slug} /> : null;
  },
  metadata(input) {
    if (!input.found.v2.locales.includes(input.locale)) return null;
    const w = wordsFor(input.found.words, input.locale).news;
    if (input.path === "/news")
      return metadataFor(input, "/news", w.title, {
        about: fill(w.lead, { academy: input.found.academy.name }, input.locale),
        type: "website",
      });
    const slug = slugOf(input.path);
    // The dispatcher awaits what this returns (generated/index.tsx `generatedMetadata` is async):
    // a post's title and words come from the API.
    return slug ? (postMetadata(input, slug) as unknown as Metadata) : null;
  },
};
