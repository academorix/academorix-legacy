import {
  SITE_NEWS_LIMITS,
  isSiteNewsTopic,
  type PublicNewsList,
  type SiteNewsSection,
} from "@academorix/domain";

import { fill, plural } from "@/src/functions/words.function";

import { t, type SiteCtx } from "../ctx";
import { Ic } from "../icons";
import { ActionLink, hrefIn, Section, SiteNavLink, Unavailable } from "../kit";
import { getNewsList } from "../news/api";
import {
  AuthorLine,
  NewsEmpty,
  newsWords,
  PostCard,
  postHref,
  Shot,
  TopicLine,
  topicName,
} from "../news/parts";

/*
 * News (canvas SiteNews, SiteNewsMore; SitesMap "News · Authored · /news"; content from
 * `GET /sites/news`, never from the document). Two ways to show it:
 *
 *   all     (the /news page) the head (eyebrow, the page's h1, the lead), the topic filters with
 *           "All news" first and the count at the end of their row (a query parameter read on the
 *           server, no script), then the newest post featured on the raised band (its picture,
 *           topic and date, title, first line, the author with the official photo and "Read the
 *           post"), then "More news" as cards of three with "Load more posts" (a link that asks
 *           for the next six). No post yet: the head and "No news yet".
 *   latest  (Home) the newest three as cards, with "All news" to the /news page. No post: nothing.
 *
 * The API down: the section's "not available" line, never a 500.
 */

const PAGE = SITE_NEWS_LIMITS.page;

/** The page's address with these query parameters (others dropped), in the visited language. */
function withQuery(ctx: SiteCtx, q: Record<string, string | null>): string {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(q)) if (v) p.set(k, v);
  const s = p.toString();
  return `${hrefIn(ctx, ctx.page.path)}${s ? `?${s}` : ""}`;
}

/** The page of the site that lists every post (an `all` news section), or `/news`. */
function newsPagePath(ctx: SiteCtx): string {
  const page = ctx.doc.pages.find((p) =>
    p.sections.some((x) => x.kind === "news" && (x as SiteNewsSection).show !== "latest"),
  );
  return page?.path ?? "/news";
}

export async function NewsSection({
  s,
  ctx,
  first,
}: {
  s: SiteNewsSection;
  ctx: SiteCtx;
  first: boolean;
}) {
  return s.show === "latest" ? (
    <LatestNews ctx={ctx} first={first} s={s} />
  ) : (
    <AllNews ctx={ctx} first={first} s={s} />
  );
}

async function LatestNews({ s, ctx, first }: { s: SiteNewsSection; ctx: SiteCtx; first: boolean }) {
  const w = newsWords(ctx);
  const list = await getNewsList(null, SITE_NEWS_LIMITS.latest, 0);
  const H = first ? "h1" : "h2";
  const head = (
    <div className="st-sec-hr">
      <div className="st-sec-h">
        <span className="st-eyebrow">{w.eyebrow}</span>
        <H className="st-h2">{t(ctx, s.title) || w.title}</H>
        {t(ctx, s.intro) ? <p className="st-lead st-muted">{t(ctx, s.intro)}</p> : null}
      </div>
      {list?.posts.length && ctx.page.path !== newsPagePath(ctx) ? (
        <ActionLink
          ctx={ctx}
          link={{ label: { [ctx.locale]: w.seeAll }, href: newsPagePath(ctx) }}
        />
      ) : null}
    </div>
  );
  if (!list)
    return (
      <Section ctx={ctx} s={s}>
        {head}
        <Unavailable ctx={ctx} />
      </Section>
    );
  if (!list.posts.length) return null;
  return (
    <Section ctx={ctx} s={s}>
      {head}
      <div className="w4-news w9-nlist">
        {list.posts.map((p) => (
          <PostCard key={p.slug} ctx={ctx} post={p} timeZone={list.timeZone} />
        ))}
      </div>
    </Section>
  );
}

async function AllNews({ s, ctx, first }: { s: SiteNewsSection; ctx: SiteCtx; first: boolean }) {
  const w = newsWords(ctx);
  const asked = ctx.query?.topic;
  const topic = asked && isSiteNewsTopic(asked) ? asked : null;
  const pages = Math.min(Math.max(Number.parseInt(ctx.query?.more ?? "1", 10) || 1, 1), 9);
  // The featured post, then `pages` lots of six.
  const list = await getNewsList(topic, 1 + PAGE * pages, 0);
  const H = first ? "h1" : "h2";
  const id = s.id.replace(/[^a-z0-9_-]/gi, "");
  const head = (
    <div className="st-sec-h">
      <span className="st-eyebrow">{w.eyebrow}</span>
      <H className="st-h1">{t(ctx, s.title) || w.title}</H>
      <p className="st-lead st-muted">
        {t(ctx, s.intro) || fill(w.lead, { academy: ctx.academy.name }, ctx.locale)}
      </p>
    </div>
  );
  if (!list)
    return (
      <Section className="st-tight" ctx={ctx} s={s}>
        {head}
        <Unavailable ctx={ctx} />
      </Section>
    );
  if (!list.total && !topic)
    return (
      <Section className="st-tight" ctx={ctx} s={s}>
        {head}
        <NewsEmpty ctx={ctx} />
      </Section>
    );
  const [featured, ...rest] = list.posts;
  const shown = list.posts.length;
  return (
    <>
      <Section className="st-tight" ctx={ctx} s={s}>
        {head}
        <Filters ctx={ctx} list={list} topic={topic} />
        {!list.total ? <p className="st-unavail w9-nnone">{w.noMatch}</p> : null}
      </Section>
      {featured ? (
        <section aria-labelledby={`${id}-f-h`} className="st-sec st-sec-alt">
          <div className="st-wrap">
            <div className={featured.cover ? "w4-feat" : "w4-feat w9-nfeat-solo"}>
              {featured.cover ? (
                <Shot
                  priority
                  ctx={ctx}
                  height={380}
                  img={featured.cover}
                  sizes="(max-width: 767px) 100vw, 680px"
                />
              ) : null}
              <div className="col g16 st-lstart">
                <TopicLine ctx={ctx} post={featured} timeZone={list.timeZone} />
                <h2 className="st-h1 w9-nfeat-h" id={`${id}-f-h`}>
                  {t(ctx, featured.title)}
                </h2>
                {t(ctx, featured.excerpt) ? (
                  <p className="st-lead">{t(ctx, featured.excerpt)}</p>
                ) : null}
                <AuthorLine
                  author={list.featuredAuthor}
                  ctx={ctx}
                  minutes={featured.readMinutes}
                  publishedAt={featured.publishedAt}
                  timeZone={list.timeZone}
                />
                <SiteNavLink
                  ctx={ctx}
                  className="st-btn"
                  data-st-primary=""
                  href={postHref(ctx, featured.slug)}
                >
                  {w.readPost}
                </SiteNavLink>
              </div>
            </div>
          </div>
        </section>
      ) : null}
      {rest.length ? (
        <section aria-labelledby={`${id}-l-h`} className="st-sec" id={`${id}-more`}>
          <div className="st-wrap">
            <div className="st-sec-h">
              <span className="st-eyebrow">{w.latestEyebrow}</span>
              <h2 className="st-h2" id={`${id}-l-h`}>
                {w.moreNews}
              </h2>
            </div>
            <div className="w4-news w9-nlist">
              {rest.map((p) => (
                <PostCard key={p.slug} ctx={ctx} post={p} timeZone={list.timeZone} />
              ))}
            </div>
            {list.total > shown ? (
              <div className="w9-nmore">
                <SiteNavLink
                  ctx={ctx}
                  className="st-btn st-btn-ghost"
                  href={`${withQuery(ctx, { topic, more: String(pages + 1) })}#${id}-more`}
                >
                  {w.loadMore}
                </SiteNavLink>
              </div>
            ) : null}
          </div>
        </section>
      ) : null}
    </>
  );
}

/** "Topic", "All news" and each topic with a post (links), then "18 posts". */
function Filters({
  ctx,
  list,
  topic,
}: {
  ctx: SiteCtx;
  list: PublicNewsList;
  topic: string | null;
}) {
  const w = newsWords(ctx);
  const topics = list.topics.filter((x) => topicName(ctx, x.topic));
  const count = plural(ctx.locale, w.posts, list.total);
  return (
    <div aria-label={w.filterLabel} className="st-filters w9-nfilters" role="group">
      <span className="st-filters-l">{w.topic}</span>
      <SiteNavLink
        ctx={ctx}
        aria-current={topic ? undefined : "true"}
        className={topic ? "chip" : "chip on"}
        data-selected={topic ? undefined : "true"}
        href={withQuery(ctx, {})}
      >
        {topic ? null : <Ic name="check" />}
        {w.allNews}
      </SiteNavLink>
      {topics.map((x) => (
        <SiteNavLink
          ctx={ctx}
          key={x.topic}
          aria-current={topic === x.topic ? "true" : undefined}
          className={topic === x.topic ? "chip on" : "chip"}
          data-selected={topic === x.topic ? "true" : undefined}
          href={withQuery(ctx, { topic: x.topic })}
        >
          {topic === x.topic ? <Ic name="check" /> : null}
          {topicName(ctx, x.topic)}
        </SiteNavLink>
      ))}
      <span className="st-count st-lend">{count}</span>
    </div>
  );
}
