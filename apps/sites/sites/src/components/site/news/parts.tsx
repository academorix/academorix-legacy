import {
  isSportTopic,
  parseNewsBody,
  type PublicNewsAuthor,
  type PublicNewsSummary,
  type PublicSiteImage,
  type SiteLocale,
  type SiteNewsInline,
  type SiteNewsTopicWord,
} from "@academorix/domain";

import { siteDateParts } from "@/src/functions/intl.function";
import { spellsOut } from "@/src/functions/locales.function";
import { fill, type NewsStrings, plural } from "@/src/functions/words.function";

import { t, type SiteCtx } from "../ctx";
import { Ic } from "../icons";
import { PhotoMark } from "../marks";
import { hrefIn, SiteLink, SiteNavLink, sportName } from "../kit";
import { pageWith } from "../live/links";
import { sportKind } from "../live/sport";
import { SiteImg, StaffCharacter } from "../media";
import { BlocksSheet } from "../sections/blocks";

/*
 * The shared parts of the site's news (canvas SiteNews, SiteNewsPost, SiteNewsMore): a post's
 * topic tag, its date in the academy's time zone, the post card of the lists, the author line
 * with the approved official photo and its verified mark (or the staff drawn character), the
 * post's words drawn from the editor's small markup (never HTML), and the empty state. Every
 * word is the academy's (through `t`) or the catalogue's `news` words.
 */

export const newsWords = (ctx: Pick<SiteCtx, "words">): NewsStrings => ctx.words.news;

/** The address of a post in the visited language. */
export const postHref = (ctx: SiteCtx, slug: string) => hrefIn(ctx, `/news/${slug}`);

/** The board's colour per topic word (sports take their kind's colour from the registry). */
const WORD_CLASS: Record<SiteNewsTopicWord, string> = {
  academy: "p-elite",
  camps: "p-team",
  results: "p-team",
  events: "p-aquatic",
};

/** A topic's name in the visited language; null for one the site doesn't know. */
export function topicName(ctx: SiteCtx, topic: string): string | null {
  if (isSportTopic(topic)) return sportName(ctx, topic);
  return newsWords(ctx).topics[topic as SiteNewsTopicWord] ?? null;
}

export function TopicTag({ ctx, topic }: { ctx: SiteCtx; topic: string }) {
  const name = topicName(ctx, topic);
  if (!name) return null;
  const kind = isSportTopic(topic) ? sportKind(topic) : null;
  const cls = isSportTopic(topic)
    ? kind
      ? `p-${kind}`
      : null
    : WORD_CLASS[topic as SiteNewsTopicWord];
  return <span className={cls ? `tag ${cls}` : "tag"}>{name}</span>;
}

/**
 * "Thu 12 Nov 2026" (with the weekday) or "12 Nov 2026", in the academy's time zone; Arabic
 * spells the weekday and month in full with Latin digits, as the board does.
 */
export function newsDate(
  locale: SiteLocale,
  iso: string,
  timeZone: string,
  withDay = true,
): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const long = spellsOut(locale);
  let parts: Intl.DateTimeFormatPart[];
  try {
    parts = siteDateParts(locale, d, {
      weekday: withDay ? (long ? "long" : "short") : undefined,
      day: "numeric",
      month: long ? "long" : "short",
      year: "numeric",
      timeZone,
    });
  } catch {
    return newsDate(locale, iso, "UTC", withDay);
  }
  const v = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  return [withDay ? v("weekday") : "", v("day"), v("month"), v("year")].filter(Boolean).join(" ");
}

/** A post's picture in its frame (the board's `w4-shot`), at a fixed height. */
export function Shot({
  ctx,
  img,
  height,
  sizes,
  priority,
  square,
}: {
  ctx: SiteCtx;
  img: PublicSiteImage;
  height: number;
  sizes: string;
  priority?: boolean;
  /** Inside a card: no rounded corners of its own. */
  square?: boolean;
}) {
  return (
    <div className={square ? "w4-shot w9-nshot-sq" : "w4-shot"} style={{ height }}>
      <SiteImg alt={t(ctx, img.alt)} img={img} priority={priority} sizes={sizes} />
    </div>
  );
}

/** The topic and the date over a post's title. */
export function TopicLine({
  ctx,
  post,
  timeZone,
}: {
  ctx: SiteCtx;
  post: Pick<PublicNewsSummary, "topic" | "publishedAt">;
  timeZone: string;
}) {
  return (
    <span className="row g8">
      <TopicTag ctx={ctx} topic={post.topic} />
      <span className="st-meta">{newsDate(ctx.locale, post.publishedAt, timeZone)}</span>
    </span>
  );
}

/** One post in a list: its picture (when it has one), topic and date, title and first line. */
export function PostCard({
  ctx,
  post,
  timeZone,
  shotHeight = 180,
}: {
  ctx: SiteCtx;
  post: PublicNewsSummary;
  timeZone: string;
  shotHeight?: number;
}) {
  return (
    <SiteNavLink ctx={ctx} className="w4-post st-card w9-ncard" href={postHref(ctx, post.slug)}>
      {post.cover ? (
        <Shot
          square
          ctx={ctx}
          height={shotHeight}
          img={post.cover}
          sizes="(max-width: 767px) 100vw, 400px"
        />
      ) : null}
      <span className="col g8 w9-ncard-b">
        <TopicLine ctx={ctx} post={post} timeZone={timeZone} />
        <b className="st-h3">{t(ctx, post.title)}</b>
        {t(ctx, post.excerpt) ? (
          <span className="st-small st-muted">{t(ctx, post.excerpt)}</span>
        ) : null}
      </span>
    </SiteNavLink>
  );
}

/** "Omar Haddad" over "Head football coach · 12 Nov 2026 · 3 min read". */
export function AuthorLine({
  ctx,
  author,
  publishedAt,
  minutes,
  timeZone,
}: {
  ctx: SiteCtx;
  author: PublicNewsAuthor | null;
  publishedAt: string;
  minutes: number;
  timeZone: string;
}) {
  const w = newsWords(ctx);
  const name = author ? t(ctx, author.name) : "";
  const meta = [
    author ? t(ctx, author.role) : "",
    newsDate(ctx.locale, publishedAt, timeZone, false),
    plural(ctx.locale, w.readMinutes, minutes),
  ]
    .filter(Boolean)
    .join(" · ");
  if (!author || !name) return <span className="st-meta">{meta}</span>;
  return (
    <div className="w4-author">
      <span className="w4-ph" style={{ ["--w4-s" as string]: "44px" }}>
        {author.photo ? (
          <>
            <SiteImg
              alt={fill(w.photoOf, { name }, ctx.locale)}
              avatar
              img={{ ...author.photo, focal: null }}
              sizes="44px"
            />
            {author.verified ? <PhotoMark small /> : null}
          </>
        ) : (
          <StaffCharacter
            className="w9-nav"
            kitColour={ctx.academy.brand}
            label={fill(w.drawnCharacter, { name }, ctx.locale)}
            seed={author.key}
          />
        )}
      </span>
      <span className="col g2">
        <b className="st-small">
          {name}
          {author.verified ? (
            <span className="sr">{` ${ctx.words.content.verifiedCoach}`}</span>
          ) : null}
        </b>
        <span className="st-meta">{meta}</span>
      </span>
    </div>
  );
}

function Inline({ ctx, parts }: { ctx: SiteCtx; parts: SiteNewsInline[] }) {
  return (
    <>
      {parts.map((p, i) =>
        p.t === "bold" ? (
          <b key={i}>{p.text}</b>
        ) : p.t === "italic" ? (
          <em key={i}>{p.text}</em>
        ) : p.t === "link" ? (
          <SiteLink key={i} className="st-link" ctx={ctx} link={{ label: {}, href: p.href }}>
            {p.text}
          </SiteLink>
        ) : (
          <span key={i}>{p.text}</span>
        ),
      )}
    </>
  );
}

/**
 * The post's words: paragraphs, headings, bulleted and numbered lists, quotes and its pictures with
 * their captions (no HTML; the marks are the editor's small markup, `parseNewsBody`).
 */
export function PostBody({
  ctx,
  body,
  images,
}: {
  ctx: SiteCtx;
  body: string;
  images: readonly PublicSiteImage[];
}) {
  const byKey = new Map(images.map((i) => [i.key, i]));
  return (
    <>
      <BlocksSheet />
      {parseNewsBody(body).map((b, i) => {
        if (b.t === "ul" || b.t === "ol") {
          const List = b.t;
          return (
            <List key={i}>
              {b.items.map((it, j) => (
                <li key={j}>
                  <Inline ctx={ctx} parts={it} />
                </li>
              ))}
            </List>
          );
        }
        if (b.t === "quote")
          return (
            <blockquote key={i}>
              <p>
                <Inline ctx={ctx} parts={b.parts} />
              </p>
            </blockquote>
          );
        if (b.t === "h")
          return (
            <h2 key={i} className="st-h3">
              {b.text}
            </h2>
          );
        if (b.t === "img") {
          const img = byKey.get(b.key);
          if (!img) return null;
          return (
            <figure key={i}>
              <Shot ctx={ctx} height={300} img={img} sizes="(max-width: 767px) 100vw, 680px" />
              {b.caption ? <figcaption className="st-meta">{b.caption}</figcaption> : null}
            </figure>
          );
        }
        return (
          <p key={i}>
            <Inline ctx={ctx} parts={b.parts} />
          </p>
        );
      })}
    </>
  );
}

/** The newspaper glyph of the empty state (copied from the board). */
function NewsGlyph() {
  return (
    <Ic>
      <path d="M4 5h13v14H6a2 2 0 0 1-2-2zM17 9h3v8a2 2 0 0 1-2 2" />
      <path d="M7 9h7M7 13h7M7 16h4" />
    </Ic>
  );
}

/** "No news yet", with the way to camps and events when the site has that page. */
export function NewsEmpty({ ctx }: { ctx: SiteCtx }) {
  const w = newsWords(ctx);
  const events = pageWith(ctx, "events");
  return (
    <div className="ap-empty">
      <span className="ap-eic">
        <NewsGlyph />
      </span>
      <b className="st-h4">{w.emptyTitle}</b>
      <p className="st-small st-muted">{w.emptyBody}</p>
      {events ? (
        <SiteNavLink ctx={ctx} className="st-link" href={hrefIn(ctx, events.path)}>
          {w.emptyLink}
          <Ic name="arrow" size={16} />
        </SiteNavLink>
      ) : null}
    </div>
  );
}
