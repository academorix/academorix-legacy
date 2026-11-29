import { SITE_LOCALES, type SiteLink, type SiteLocale, type SiteText } from "./site";
import {
  SITE_IMAGE_KEY,
  siteImageDeclarationProblems,
  type PublicSiteImage,
  type SiteImage,
} from "./site-image";
import { REGISTRY_SPORTS } from "../sports/sports";

/*
 * News on an academy website (sites revamp, canvas SiteNews, SiteNewsPost, SiteNewsMore; SitesMap
 * "News · Authored · /news"). Staff write short posts in the Website editor: a title, a topic, the
 * post in the one rich text editor (bold, italic, a heading, a link, lists, a quote, a picture), a cover picture through
 * the site picture path (with its people declaration and consent) and an author chosen from the
 * academy's staff. A post publishes on its own button or at a set time, apart from the site's
 * publish. The public sees published posts on `/news` (a list with topic filters), on
 * `/news/<slug>` (the post) and in a `news` section (the latest three on Home).
 *
 * Posts are the academy's own words. No person's data: the author is a staff member, shown only
 * while their own "Show me on the academy website" answer is yes (the coaches rule), with the name
 * and role line the editor typed and their approved official photo; a picture of athletes is
 * public only while every tagged athlete consents (the site picture rule). Pure, so the API, the
 * site and the editor share it.
 */

// --- topics ----------------------------------------------------------------------------------

/** The topics that are not a sport (spelled out: Encore's schema parser reads wire types). */
export type SiteNewsTopicWord = "academy" | "camps" | "results" | "events";
export const SITE_NEWS_TOPIC_WORDS = [
  "academy",
  "camps",
  "results",
  "events",
] as const satisfies readonly SiteNewsTopicWord[];

/** A post's topic: one of the words, or a sport key from the registry ("swimming"). */
export const isSiteNewsTopic = (v: unknown): v is string =>
  typeof v === "string" &&
  ((SITE_NEWS_TOPIC_WORDS as readonly string[]).includes(v) ||
    (REGISTRY_SPORTS as readonly string[]).includes(v));

/** True when the topic is a sport key (its tag takes the sport's name and kind colour). */
export const isSportTopic = (v: string): boolean =>
  !(SITE_NEWS_TOPIC_WORDS as readonly string[]).includes(v) &&
  (REGISTRY_SPORTS as readonly string[]).includes(v);

// --- the stored post -------------------------------------------------------------------------

/** Spelled out for Encore's schema parser. */
export type SiteNewsStatus = "draft" | "scheduled" | "published";
export const SITE_NEWS_STATUSES = [
  "draft",
  "scheduled",
  "published",
] as const satisfies readonly SiteNewsStatus[];

/** The staff member a post is by, with the words the public sees (never a family member). */
export interface SiteNewsAuthor {
  /** `stf_…`: the staff member (internal, never public). */
  ref: string;
  /** The name the public sees, per language ("Omar Haddad"). */
  label: SiteText;
  /** The role line ("Head football coach"). */
  role?: SiteText;
}

/** What the editor writes (create and save). */
export interface SiteNewsPostInput {
  title: SiteText;
  topic: string;
  /**
   * The post, per language, in the editor's small markup (one rich text editor): paragraphs apart
   * by a blank line, `## ` a heading, `**bold**`, `*italic*`, `[words](link)`, lines starting `- ` a
   * bulleted list, `1. ` a numbered list, `> ` a quote, and a picture on its own line as
   * `![caption](img_…)` naming one of `images`.
   */
  body: SiteText;
  cover: SiteImage | null;
  /** The pictures inside the post (at most `SITE_NEWS_LIMITS.images`). */
  images: SiteImage[];
  author: SiteNewsAuthor | null;
  /**
   * The buttons under the post (at most `SITE_NEWS_LIMITS.links`; the first is filled, the second
   * a ghost button): "Book the winter camp" to `/trial`. A page of the site, https, mailto or tel.
   */
  links: SiteLink[];
}

/** A post as the editor reads it. */
export interface SiteNewsPost extends SiteNewsPostInput {
  /** `nws_…` */
  id: string;
  /** The address part: `/news/<slug>`; fixed once the post was first published. */
  slug: string;
  /** As stored; a scheduled post whose time has come is public (`siteNewsLive`). */
  status: SiteNewsStatus;
  /** When a scheduled post goes live (ISO), else null. */
  publishAt: string | null;
  /** When it first went live (ISO): the date on the post. */
  publishedAt: string | null;
  /** The save guard: a save names the version it edited. */
  version: number;
  updatedAt: string;
}

/**
 * A picture's photo-consent state as the editor shows it (board EditorNewsPost "cover with consent
 * chip"): `none` no people, `staff` staff only, `cleared` every tagged athlete consents now,
 * `blocked` at least one does not (the picture is hidden on the site and Publish is disabled).
 */
export type SiteNewsConsentState = "none" | "staff" | "cleared" | "blocked";

export interface SiteNewsConsent {
  state: SiteNewsConsentState;
  /** Athletes tagged, and how many of them consent now (never who). */
  tagged: number;
  shown: number;
}

/** The pictures of a post (the cover and the ones the body uses) and how many are cleared. */
export interface SiteNewsPictures {
  total: number;
  /** Cleared = `none`, `staff` or `cleared`. */
  cleared: number;
  blocked: number;
}

/**
 * The consent state of one picture, from the athletes' answers now (pure). A picture with athletes
 * and an unknown answer counts as not consenting (fails closed).
 */
export function newsConsentOf(
  image: { people: "none" | "staff" | "athletes"; athletes?: readonly string[] } | null | undefined,
  consents: ReadonlyMap<string, boolean>,
): SiteNewsConsent | null {
  if (!image) return null;
  if (image.people === "none") return { state: "none", tagged: 0, shown: 0 };
  if (image.people === "staff") return { state: "staff", tagged: 0, shown: 0 };
  const tagged = [...new Set(image.athletes ?? [])];
  const shown = tagged.filter((id) => consents.get(id) === true).length;
  return {
    state: tagged.length > 0 && shown === tagged.length ? "cleared" : "blocked",
    tagged: tagged.length,
    shown,
  };
}

/** A post as the editor reads it over the wire (`GET /marketing/site/v2/news…`). */
export interface SiteNewsPostWire extends SiteNewsPost {
  /** The cover's photo-consent chip; null without a cover. */
  coverConsent: SiteNewsConsent | null;
  /** How many of the post's pictures are cleared for the public ("2 of 3 pictures cleared"). */
  pictures: SiteNewsPictures;
  /** What staff see now: a scheduled post whose time has come reads as published. */
  shownStatus: SiteNewsStatus;
  /** The last editor's name as identity has it now (never stored); null when unknown. */
  editedBy: string | null;
  /** What Publish (or Schedule) still needs, in the site's language; empty = ready. */
  publishProblems: string[];
}

/** `GET /marketing/site/v2/news`: the posts, newest change first. */
export interface SiteNewsListWire {
  posts: SiteNewsPostWire[];
  /** The site's language (publish needs the title and the post in it). */
  defaultLocale: SiteLocale;
  /** The academy's time zone (scheduled times are chosen in it). */
  timeZone: string;
}

export const SITE_NEWS_LIMITS = {
  title: 120,
  /** The post, per language. */
  body: 12_000,
  slug: 80,
  images: 8,
  links: 2,
  linkLabel: 60,
  /** Posts kept per academy (drafts included). */
  posts: 500,
  /** The latest posts a Home section shows. */
  latest: 3,
  /** Posts per "Load more" on /news (after the featured one). */
  page: 6,
  /** The most a list answers at once. */
  list: 60,
  /** A card's line, from the post's first paragraph. */
  excerpt: 180,
  caption: 200,
  /** Reading speed for "3 min read". */
  wordsPerMinute: 200,
  /** How far ahead a post can be scheduled, in days. */
  scheduleDays: 365,
} as const;

/** Whether a stored post is public at `now`: published, or scheduled and its time has come. */
export function siteNewsLive(
  p: { status: SiteNewsStatus; publishAt: string | null },
  now: Date,
): boolean {
  if (p.status === "published") return true;
  return p.status === "scheduled" && !!p.publishAt && Date.parse(p.publishAt) <= now.getTime();
}

/** The status staff see at `now` (a due scheduled post reads as published). */
export const siteNewsShownStatus = (
  p: { status: SiteNewsStatus; publishAt: string | null },
  now: Date,
): SiteNewsStatus => (siteNewsLive(p, now) ? "published" : p.status);

// --- the markup ------------------------------------------------------------------------------

export type SiteNewsInline =
  | { t: "text"; text: string }
  | { t: "bold"; text: string }
  | { t: "italic"; text: string }
  | { t: "link"; text: string; href: string };

export type SiteNewsBlock =
  | { t: "p"; parts: SiteNewsInline[] }
  | { t: "h"; text: string }
  | { t: "img"; key: string; caption: string }
  /** A bulleted list: lines starting `- `. */
  | { t: "ul"; items: SiteNewsInline[][] }
  /** A numbered list: lines starting `1. `, `2. ` … (the site numbers them itself). */
  | { t: "ol"; items: SiteNewsInline[][] }
  /** A quote: lines starting `> `. */
  | { t: "quote"; parts: SiteNewsInline[] };

const PICTURE_LINE = /^!\[([^\]\n]{0,200})\]\(((?:img)_[A-Za-z0-9_-]{8,40})\)$/;
const LINK_HREF =
  /^(?:https:\/\/[^\s()<>"']{1,500}|mailto:[^\s()<>"']{3,200}|tel:\+?[0-9 ()-]{3,30}|\/[a-z0-9/_#-]{0,200})$/;
const INLINE =
  /\*\*([^*\n]{1,300})\*\*|(?<![*\w])\*(?![\s*])([^*\n]{1,300}?)(?<![\s*])\*(?![*\w])|\[([^\]\n]{1,200})\]\(([^)\s]{1,500})\)/g;
const BULLET = /^- (.*)$/;
const NUMBER = /^\d{1,3}\. (.*)$/;
const QUOTE = /^> ?(.*)$/;

/** A link the post may carry: https, mailto, tel or a page of the site. */
export const isNewsHref = (h: string): boolean => LINK_HREF.test(h);

function inlines(text: string): SiteNewsInline[] {
  const out: SiteNewsInline[] = [];
  let last = 0;
  for (const m of text.matchAll(INLINE)) {
    const at = m.index ?? 0;
    if (at > last) out.push({ t: "text", text: text.slice(last, at) });
    if (m[1] !== undefined) out.push({ t: "bold", text: m[1] });
    else if (m[2] !== undefined) out.push({ t: "italic", text: m[2] });
    else if (m[3] !== undefined && m[4] !== undefined && isNewsHref(m[4]))
      out.push({ t: "link", text: m[3], href: m[4] });
    else out.push({ t: "text", text: m[0] });
    last = at + m[0].length;
  }
  if (last < text.length) out.push({ t: "text", text: text.slice(last) });
  return out;
}

/** The post's blocks (pure, total: anything it does not know is plain text). */
export function parseNewsBody(body: string | null | undefined): SiteNewsBlock[] {
  if (!body) return [];
  return body
    .replace(/\r\n?/g, "\n")
    .split(/\n{2,}/)
    .map((b) => b.trim())
    .filter(Boolean)
    .map((b): SiteNewsBlock => {
      const pic = PICTURE_LINE.exec(b);
      if (pic) return { t: "img", key: pic[2]!, caption: pic[1]!.trim() };
      if (b.startsWith("## ")) return { t: "h", text: b.slice(3).replace(/\s+/g, " ").trim() };
      // A list or a quote: every line of the block carries the same marker; otherwise it is text.
      const lines = b.split("\n").map((l) => l.trim());
      const each = (re: RegExp) => lines.every((l) => re.test(l) && (re.exec(l)?.[1] ?? "").trim());
      const rest = (re: RegExp) => lines.map((l) => (re.exec(l)?.[1] ?? "").trim());
      if (each(BULLET)) return { t: "ul", items: rest(BULLET).map(inlines) };
      if (each(NUMBER)) return { t: "ol", items: rest(NUMBER).map(inlines) };
      if (each(QUOTE)) return { t: "quote", parts: inlines(rest(QUOTE).join(" ")) };
      return { t: "p", parts: inlines(b.replace(/\s*\n\s*/g, " ")) };
    });
}

const plain = (parts: SiteNewsInline[]) => parts.map((p) => p.text).join("");

/** The words of any block as plain text (a picture: its caption). */
export const newsBlockText = (b: SiteNewsBlock): string => {
  switch (b.t) {
    case "p":
    case "quote":
      return plain(b.parts);
    case "h":
      return b.text;
    case "ul":
    case "ol":
      return b.items.map(plain).join(" ");
    case "img":
      return b.caption;
  }
};

/** The picture keys the post names, in order, each once. */
export const newsBodyImageKeys = (body: SiteText | null | undefined): string[] => [
  ...new Set(
    Object.values(body ?? {}).flatMap((v) =>
      parseNewsBody(v).flatMap((b) => (b.t === "img" ? [b.key] : [])),
    ),
  ),
];

/** A card's line: the first paragraph as plain words, cut at a word near `max` (pure). */
export function newsExcerpt(
  body: string | null | undefined,
  max: number = SITE_NEWS_LIMITS.excerpt,
): string {
  const first = parseNewsBody(body).find((b) => b.t === "p");
  if (!first || first.t !== "p") return "";
  const text = plain(first.parts).trim();
  if (text.length <= max) return text;
  const cut = text.slice(0, max);
  const space = cut.lastIndexOf(" ");
  return `${(space > max * 0.5 ? cut.slice(0, space) : cut).replace(/[\s,.;:]+$/, "")}…`;
}

/** Minutes to read (at least 1). */
export function newsReadMinutes(body: string | null | undefined): number {
  const words = parseNewsBody(body)
    .map(newsBlockText)
    .join(" ")
    .split(/\s+/)
    .filter(Boolean).length;
  return Math.max(1, Math.ceil(words / SITE_NEWS_LIMITS.wordsPerMinute));
}

// --- the editor's toolbar on the markup ------------------------------------------------------

/** The post's text with the selection after a toolbar step (pure; the editor's field applies it). */
export interface NewsEdit {
  text: string;
  start: number;
  end: number;
}

const clampSel = (text: string, start: number, end: number): [number, number] => {
  const a = Math.max(0, Math.min(start, text.length));
  const b = Math.max(a, Math.min(end, text.length));
  return [a, b];
};

/** Bold: the selection between `**` (unwrapped when it already is); nothing chosen, an empty pair. */
export function newsBold(text: string, start: number, end: number): NewsEdit {
  const [a, b] = clampSel(text, start, end);
  if (text.slice(a - 2, a) === "**" && text.slice(b, b + 2) === "**")
    return {
      text: text.slice(0, a - 2) + text.slice(a, b) + text.slice(b + 2),
      start: a - 2,
      end: b - 2,
    };
  const sel = text.slice(a, b);
  return { text: `${text.slice(0, a)}**${sel}**${text.slice(b)}`, start: a + 2, end: b + 2 };
}

/** Heading: the paragraph the cursor is in starts with `## ` (removed when it already does). */
export function newsHeading(text: string, start: number, end: number): NewsEdit {
  const [a, b] = clampSel(text, start, end);
  const lineStart = text.lastIndexOf("\n", a - 1) + 1;
  if (text.startsWith("## ", lineStart))
    return {
      text: text.slice(0, lineStart) + text.slice(lineStart + 3),
      start: Math.max(lineStart, a - 3),
      end: Math.max(lineStart, b - 3),
    };
  return {
    text: `${text.slice(0, lineStart)}## ${text.slice(lineStart)}`,
    start: a + 3,
    end: b + 3,
  };
}

/** Italic: the selection between `*` (unwrapped when it already is); nothing chosen, an empty pair. */
export function newsItalic(text: string, start: number, end: number): NewsEdit {
  const [a, b] = clampSel(text, start, end);
  const single = (i: number) => text[i] === "*" && text[i - 1] !== "*" && text[i + 1] !== "*";
  if (a >= 1 && single(a - 1) && b < text.length && single(b))
    return {
      text: text.slice(0, a - 1) + text.slice(a, b) + text.slice(b + 1),
      start: a - 1,
      end: b - 1,
    };
  const sel = text.slice(a, b);
  return { text: `${text.slice(0, a)}*${sel}*${text.slice(b)}`, start: a + 1, end: b + 1 };
}

/**
 * Lines of the selection that begin with `marker` get it removed when every one has it, else they
 * all get it (a numbered list counts from 1). Used by the list and quote steps.
 */
function lineMarker(
  text: string,
  start: number,
  end: number,
  kind: "bullet" | "number" | "quote",
): NewsEdit {
  const [a, b] = clampSel(text, start, end);
  const from = text.lastIndexOf("\n", a - 1) + 1;
  const nl = text.indexOf("\n", b);
  const to = nl < 0 ? text.length : nl;
  const lines = text.slice(from, to).split("\n");
  const re = kind === "bullet" ? /^- / : kind === "number" ? /^\d{1,3}\. / : /^> ?/;
  const allMarked = lines.every((l) => re.test(l));
  const next = lines.map((l, i) =>
    allMarked
      ? l.replace(re, "")
      : `${kind === "bullet" ? "- " : kind === "number" ? `${i + 1}. ` : "> "}${l.replace(/^(- |\d{1,3}\. |> ?|## )/, "")}`,
  );
  const body = next.join("\n");
  return {
    text: text.slice(0, from) + body + text.slice(to),
    start: from,
    end: from + body.length,
  };
}

/** Bulleted list: each line of the selection starts `- ` (removed when all already do). */
export const newsBulletList = (text: string, start: number, end: number): NewsEdit =>
  lineMarker(text, start, end, "bullet");

/** Numbered list: each line of the selection starts `1. `, `2. ` … (removed when all already do). */
export const newsNumberedList = (text: string, start: number, end: number): NewsEdit =>
  lineMarker(text, start, end, "number");

/** Quote: each line of the selection starts `> ` (removed when all already do). */
export const newsQuote = (text: string, start: number, end: number): NewsEdit =>
  lineMarker(text, start, end, "quote");

/** Link: the selection (or the address itself) as `[words](href)`; null when `href` is not allowed. */
export function newsLink(text: string, start: number, end: number, href: string): NewsEdit | null {
  const h = href.trim();
  if (!isNewsHref(h)) return null;
  const [a, b] = clampSel(text, start, end);
  const words =
    text
      .slice(a, b)
      .replace(/[[\]\n]/g, " ")
      .trim() || h;
  const md = `[${words}](${h})`;
  return { text: text.slice(0, a) + md + text.slice(b), start: a, end: a + md.length };
}

/** Picture: `![caption](key)` as its own paragraph after the paragraph the cursor is in. */
export function newsPicture(text: string, at: number, key: string, caption: string): NewsEdit {
  const [a] = clampSel(text, at, at);
  const next = text.indexOf("\n\n", a);
  const cut = next < 0 ? text.length : next;
  const line = `![${caption
    .replace(/[[\]\n]/g, " ")
    .trim()
    .slice(0, SITE_NEWS_LIMITS.caption)}](${key})`;
  const before = text.slice(0, cut).replace(/\s+$/, "");
  const after = text.slice(cut).replace(/^\s+/, "");
  const head = before ? `${before}\n\n` : "";
  const out = `${head}${line}${after ? `\n\n${after}` : ""}`;
  const pos = head.length + line.length;
  return { text: out, start: pos, end: pos };
}

/** The address part from a title (latin letters and digits; empty when none). */
export function newsSlug(title: string | null | undefined): string {
  return (title ?? "")
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, SITE_NEWS_LIMITS.slug)
    .replace(/-+$/g, "");
}

export const NEWS_SLUG = /^[a-z0-9](?:[a-z0-9-]{0,78}[a-z0-9])?$/;
export const NEWS_ID = /^nws_[A-Za-z0-9_-]{12}$/;

// --- checks ----------------------------------------------------------------------------------

const STAFF_REF = /^stf_[A-Za-z0-9]{6,40}$/;

/**
 * What a post is missing (pure; empty = fine). `complete` is the publish (and schedule) check: the
 * title and the post in the site's language; a save checks shapes and limits only.
 */
export function siteNewsProblems(
  p: SiteNewsPostInput,
  opts: { complete: boolean; defaultLocale: SiteLocale },
): string[] {
  const out: string[] = [];
  const text = (where: string, t: SiteText | undefined | null, max: number, required: boolean) => {
    if (t === undefined || t === null) {
      if (required && opts.complete) out.push(`${where}: write it`);
      return;
    }
    if (typeof t !== "object" || Array.isArray(t)) {
      out.push(`${where}: must be text per language`);
      return;
    }
    for (const [lang, v] of Object.entries(t)) {
      if (!(SITE_LOCALES as readonly string[]).includes(lang))
        out.push(`${where}: language ${lang} is not available`);
      else if (typeof v !== "string") out.push(`${where}: ${lang} must be text`);
      else if (v.length > max) out.push(`${where}: longer than ${max} characters`);
    }
    if (required && opts.complete && !t[opts.defaultLocale]?.trim())
      out.push(`${where}: write it in ${opts.defaultLocale}`);
  };
  const picture = (where: string, i: SiteImage | null | undefined) => {
    if (i === null || i === undefined) return;
    if (typeof i !== "object" || !SITE_IMAGE_KEY.test(i.key) || !i.key.startsWith("img_")) {
      out.push(`${where}: not a picture of this site`);
      return;
    }
    text(`${where}.alt`, i.alt, 200, false);
    for (const msg of siteImageDeclarationProblems(i)) out.push(`${where}: ${msg}`);
  };
  if (!p || typeof p !== "object") return ["post: not a post"];
  text("title", p.title, SITE_NEWS_LIMITS.title, true);
  text("body", p.body, SITE_NEWS_LIMITS.body, true);
  if (!isSiteNewsTopic(p.topic)) out.push("topic: choose a topic");
  picture("cover", p.cover);
  const images = Array.isArray(p.images) ? p.images : [];
  if (!Array.isArray(p.images)) out.push("images: must be a list");
  if (images.length > SITE_NEWS_LIMITS.images)
    out.push(`images: at most ${SITE_NEWS_LIMITS.images}`);
  images.forEach((i, k) => picture(`images[${k}]`, i));
  const have = new Set(images.map((i) => i?.key));
  for (const key of newsBodyImageKeys(p.body))
    if (!have.has(key)) out.push(`body: the picture ${key} is not in this post`);
  const links = Array.isArray(p.links) ? p.links : [];
  if (p.links !== undefined && !Array.isArray(p.links)) out.push("links: must be a list");
  if (links.length > SITE_NEWS_LIMITS.links) out.push(`links: at most ${SITE_NEWS_LIMITS.links}`);
  links.forEach((l, k) => {
    if (!l || typeof l !== "object" || typeof l.href !== "string" || !isNewsHref(l.href))
      out.push(`links[${k}]: a page of the site, https, mailto or tel`);
    text(`links[${k}].label`, l?.label, SITE_NEWS_LIMITS.linkLabel, true);
  });
  if (p.author !== null && p.author !== undefined) {
    if (typeof p.author !== "object" || !STAFF_REF.test(p.author.ref))
      out.push("author: choose a member of staff");
    else {
      text("author.label", p.author.label, 80, true);
      text("author.role", p.author.role, 80, false);
    }
  }
  return out;
}

// --- what the public sees --------------------------------------------------------------------

/** The author as the public sees them: words and the approved official photo, never an id. */
export interface PublicNewsAuthor {
  name: SiteText;
  role: SiteText | null;
  /** The approved official photo through `/sites/image` (`stf_…`), or null: the drawn character. */
  photo: { key: string; width: number; height: number } | null;
  /** An opaque per-site key (the drawn character's seed). */
  key: string;
  /**
   * The server's Verified coach mark (site-marks.ts): `true` only when the verification source
   * says the author is verified now; absent otherwise, and the site then draws no mark.
   */
  verified?: true;
}

/** A post in a list (`/news`, the Home section, "Keep reading"). */
export interface PublicNewsSummary {
  slug: string;
  title: SiteText;
  topic: string;
  /** The first paragraph, cut (per language). */
  excerpt: SiteText;
  cover: PublicSiteImage | null;
  publishedAt: string;
  readMinutes: number;
}

/** One post as `/news/<slug>` draws it. */
export interface PublicNewsPost extends PublicNewsSummary {
  body: SiteText;
  /** The pictures inside the post that may be public now (others leave their lines out). */
  images: PublicSiteImage[];
  author: PublicNewsAuthor | null;
  /** The buttons under the post (labels per language, hrefs checked). */
  links: SiteLink[];
}

export interface PublicNewsTopicCount {
  topic: string;
  count: number;
}

/** `GET /sites/news?host=&topic=&limit=`: newest first. */
export interface PublicNewsList {
  posts: PublicNewsSummary[];
  /** Every public post (with the topic filter, those of the topic). */
  total: number;
  /** The topics with at least one public post, by count then name. */
  topics: PublicNewsTopicCount[];
  /** The academy's time zone (dates are drawn in it). */
  timeZone: string;
  /**
   * The author of the first post of the first page (the /news page's featured post), shown by
   * the same rule as on the post; null otherwise.
   */
  featuredAuthor: PublicNewsAuthor | null;
}

/** `GET /sites/news/post?host=&slug=`: the post and up to three others to keep reading. */
export interface PublicNewsPostWire {
  post: PublicNewsPost;
  more: PublicNewsSummary[];
  timeZone: string;
}

/** The size a picture may be public at, or null (the site picture rule, decided by the API). */
export type NewsImageLookup = (image: SiteImage) => { width: number; height: number } | null;

const positive = (n: unknown): n is number => Number.isInteger(n) && (n as number) > 0;

function publicPicture(
  i: SiteImage | null | undefined,
  lookup: NewsImageLookup,
): PublicSiteImage | null {
  if (!i || typeof i !== "object" || !SITE_IMAGE_KEY.test(i.key)) return null;
  if (siteImageDeclarationProblems(i).length) return null;
  const size = lookup(i);
  if (!size || !positive(size.width) || !positive(size.height)) return null;
  return {
    key: i.key,
    alt: i.alt && typeof i.alt === "object" ? i.alt : {},
    width: size.width,
    height: size.height,
    ...(i.focal &&
    typeof i.focal.x === "number" &&
    typeof i.focal.y === "number" &&
    i.focal.x >= 0 &&
    i.focal.x <= 1 &&
    i.focal.y >= 0 &&
    i.focal.y <= 1
      ? { focal: { x: i.focal.x, y: i.focal.y } }
      : {}),
  };
}

const perLocale = (t: SiteText, f: (v: string) => string): SiteText => {
  const out: SiteText = {};
  for (const l of SITE_LOCALES) if (typeof t?.[l] === "string" && t[l]!.trim()) out[l] = f(t[l]!);
  return out;
};

/** Drop picture lines whose picture is not public now (pure). */
function bodyWithout(body: SiteText, publicKeys: ReadonlySet<string>): SiteText {
  return perLocale(body, (v) =>
    v
      .replace(/\r\n?/g, "\n")
      .split(/\n{2,}/)
      .filter((b) => {
        const m = PICTURE_LINE.exec(b.trim());
        return !m || publicKeys.has(m[2]!);
      })
      .join("\n\n"),
  );
}

/** A stored post as a list item (pure); null when it has no title or date. */
export function publicNewsSummary(
  p: Pick<SiteNewsPost, "slug" | "title" | "topic" | "body" | "cover" | "publishedAt">,
  lookup: NewsImageLookup,
): PublicNewsSummary | null {
  if (!p.publishedAt || !Object.values(p.title ?? {}).some((v) => v?.trim())) return null;
  return {
    slug: p.slug,
    title: perLocale(p.title, (v) => v),
    topic: p.topic,
    excerpt: perLocale(p.body, (v) => newsExcerpt(v)),
    cover: publicPicture(p.cover, lookup),
    publishedAt: p.publishedAt,
    readMinutes: Math.max(1, ...Object.values(p.body ?? {}).map((v) => newsReadMinutes(v))),
  };
}

/** A stored post as `/news/<slug>` draws it (pure): pictures by the lookup, the author as given. */
export function publicNewsPost(
  p: Pick<
    SiteNewsPost,
    "slug" | "title" | "topic" | "body" | "cover" | "images" | "publishedAt" | "links"
  >,
  lookup: NewsImageLookup,
  author: PublicNewsAuthor | null,
): PublicNewsPost | null {
  const summary = publicNewsSummary(p, lookup);
  if (!summary) return null;
  const images = (Array.isArray(p.images) ? p.images : []).flatMap(
    (i) => publicPicture(i, lookup) ?? [],
  );
  const keys = new Set(images.map((i) => i.key));
  const links = (Array.isArray(p.links) ? p.links : [])
    .slice(0, SITE_NEWS_LIMITS.links)
    .flatMap((l) =>
      l && typeof l.href === "string" && isNewsHref(l.href)
        ? [{ label: perLocale(l.label, (v) => v), href: l.href }]
        : [],
    )
    .filter((l) => Object.keys(l.label).length > 0);
  return { ...summary, body: bodyWithout(p.body, keys), images, author, links };
}

/** Topics with their counts, by count (most first) then key (pure). */
export function newsTopicCounts(topics: readonly string[]): PublicNewsTopicCount[] {
  const m = new Map<string, number>();
  for (const t of topics) if (isSiteNewsTopic(t)) m.set(t, (m.get(t) ?? 0) + 1);
  return [...m.entries()]
    .map(([topic, count]) => ({ topic, count }))
    .sort((a, b) => b.count - a.count || a.topic.localeCompare(b.topic));
}

// --- the section -----------------------------------------------------------------------------

/**
 * A news section (new kind `news`, authored): `all` is the `/news` page (the featured post, the
 * topic filters and the list with "Load more"); `latest` the newest three (Home). The posts come
 * from `GET /sites/news`, never from the document.
 */
export interface SiteNewsSection {
  /** Stable within the document: `[a-z0-9_-]`, 2–24 characters. */
  id: string;
  hidden?: boolean;
  spacing?: "compact" | "regular" | "roomy";
  anchor?: string | null;
  kind: "news";
  title?: SiteText;
  intro?: SiteText;
  show?: SiteNewsShow;
}

export type SiteNewsShow = "all" | "latest";
export const SITE_NEWS_SHOW = ["all", "latest"] as const satisfies readonly SiteNewsShow[];
