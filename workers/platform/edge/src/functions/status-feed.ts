// The status file (ACA-2938): the status page's public feed (Better Stack, `<status host>/feed.rss`)
// reduced to one tiny answer the console, Ops and the phone app read for their incident banner. Pure:
// no fetch, no KV, no clock of its own (src/status.ts does the reading, caching and serving).
//
// The feed carries every update of every status report and maintenance, newest first, with no
// "resolved" field: Better Stack puts the report title on each item (maintenance titles start with
// "Maintenance:", or "Scheduled maintenance:" while it is still to come) and the update's own words in
// the description. So a report is read from its newest update, and it is closed when EITHER that
// update's TITLE starts with a closing template's prefix ("Resolved:" / "تم حل", "Maintenance complete"
// / "اكتملت الصيانة"; CTO ruling, ACA-2938 r2) OR its TEXT opens with the closing template's fixed
// words ("The problem with … is resolved" / "تم حل المشكلة في", "The planned maintenance is complete" /
// "اكتملت الصيانة المجدولة"; CTO ruling, ACA-2938 r3), both from apps/academorix/docs/src/internal/runbooks/status-page-templates.md
// and both read after the "{product}: " lead, Latin "Academorix:" or Arabic "أكاديموريكس:" (PRODUCT_LEADS);
// or, as the backstop, when it has gone quiet for 24 hours.
//
// What leaves this file: the state (operational, incident, maintenance), the maintenance phase, the
// report's title as posted on the public page (no Better Stack prefix), its first update's time, a link
// to it on the status page, and the report's public path as its id. Nothing personal: the feed is the
// public page, and its words follow the templates' rules (no vendor, academy or person names).
//
// Never throws. Something that is not an RSS or Atom feed answers null (the caller keeps its last good
// answer); a feed with nothing open answers "operational".
//
// Erasable TypeScript only (no enums, no parameter properties): Node runs this file as it is.

export type StatusState = "operational" | "incident" | "maintenance";
export type MaintenancePhase = "planned" | "running";

/**
 * The status file, served at STATUS_FILE_PATH. `v` is the shape's version; a reader ignores a file
 * of another version. The client copy of this shape is packages/academorix/domain/src/core/site/status-file.ts;
 * src/status.test.ts keeps the two in step.
 */
export interface StatusFile {
  readonly v: 1;
  readonly state: StatusState;
  /** Maintenance only: still to come ("Scheduled maintenance:") or under way. */
  readonly phase: MaintenancePhase | null;
  /** The report's title as the status page shows it, at most TITLE_MAX characters. */
  readonly title: string | null;
  /** The report's first update (ISO). */
  readonly start: string | null;
  /** Kept for the shape: the feed never says when an open report ends. */
  readonly end: string | null;
  /** The report on the status page, or the status page itself. */
  readonly url: string;
  /** The report's public path (`incident/123`, `maintenance/456`): the banner's dismiss key. */
  readonly id: string | null;
  /** When the edge last read the feed (ISO); null when it never has. */
  readonly checkedAt: string | null;
}

export const STATUS_FILE_VERSION = 1;
export const TITLE_MAX = 140;
/** An open incident report with no update for this long is read as forgotten, not as an outage. */
export const INCIDENT_QUIET_MS = 24 * 3600 * 1000;
/** The same for maintenance under way. */
export const RUNNING_QUIET_MS = 24 * 3600 * 1000;
/** Maintenance is announced at least 48 hours ahead (incident standard, section 5); 14 days at most. */
export const PLANNED_QUIET_MS = 14 * 24 * 3600 * 1000;
/** The longest feed this file reads (a status page's feed is a few kilobytes). */
export const FEED_MAX_CHARS = 512 * 1024;

/** The answer with nothing open. */
export function operational(statusUrl: string, checkedAt: string | null): StatusFile {
  return {
    v: 1,
    state: "operational",
    phase: null,
    title: null,
    start: null,
    end: null,
    url: statusUrl,
    id: null,
    checkedAt,
  };
}

/** One feed item, as read. */
export interface FeedItem {
  readonly title: string;
  readonly link: string | null;
  readonly guid: string | null;
  readonly at: number | null;
  readonly category: string;
  readonly text: string;
}

const NAMED: Readonly<Record<string, string>> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
};

/** XML/HTML entities decoded; an unknown or out-of-range one is dropped. */
export function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#[0-9]+|[a-z]+);/gi, (_m, e: string) => {
    if (e[0] === "#") {
      const n = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(n) && n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : "";
    }
    return NAMED[e.toLowerCase()] ?? "";
  });
}

/** An element's text: CDATA unwrapped, markup (an HTML description) stripped, entities decoded. */
export function textOf(raw: string): string {
  const cdata = raw.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, (_m, c: string) =>
    c.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;"),
  );
  // An RSS description holds HTML escaped once: decode, strip its tags, decode what is left.
  const once = decodeEntities(cdata.replace(/<[^>]*>/g, " "));
  return decodeEntities(once.replace(/<[^>]*>/g, " "))
    .replace(/\s+/g, " ")
    .trim();
}

/** The first `<name>` element's inner text in `block`, or null. */
function element(block: string, name: string): string | null {
  const m = new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`, "i").exec(block);
  return m ? textOf(m[1]!) : null;
}

/** An attribute of the first `<name …>` element in `block`. */
function attribute(block: string, name: string, attr: string): string | null {
  const tag = new RegExp(`<${name}\\s[^>]*>`, "i").exec(block);
  if (!tag) return null;
  const m = new RegExp(`\\s${attr}\\s*=\\s*("([^"]*)"|'([^']*)')`, "i").exec(tag[0]);
  return m ? decodeEntities(m[2] ?? m[3] ?? "") : null;
}

const time = (v: string | null): number | null => {
  if (!v) return null;
  const t = Date.parse(v);
  return Number.isNaN(t) ? null : t;
};

/**
 * The items of an RSS 2.0 or Atom feed, or null when `xml` is neither (an HTML error page, a
 * truncated answer, an empty body). Never throws.
 */
export function readFeed(xml: string): FeedItem[] | null {
  if (typeof xml !== "string" || xml.length === 0 || xml.length > FEED_MAX_CHARS) return null;
  const rss = /<rss[\s>]/i.test(xml) && /<\/rss>/i.test(xml);
  const atom = !rss && /<feed[\s>]/i.test(xml) && /<\/feed>/i.test(xml);
  if (!rss && !atom) return null;
  const items: FeedItem[] = [];
  const re = rss
    ? /<item(?:\s[^>]*)?>([\s\S]*?)<\/item>/gi
    : /<entry(?:\s[^>]*)?>([\s\S]*?)<\/entry>/gi;
  for (let m = re.exec(xml); m; m = re.exec(xml)) {
    const b = m[1]!;
    const title = element(b, "title") ?? "";
    const link = rss ? element(b, "link") : (attribute(b, "link", "href") ?? element(b, "link"));
    const guid = element(b, rss ? "guid" : "id");
    const at = rss
      ? time(element(b, "pubDate"))
      : (time(element(b, "updated")) ?? time(element(b, "published")));
    const category = rss
      ? (element(b, "category") ?? "")
      : (attribute(b, "category", "term") ?? element(b, "category") ?? "");
    const text = rss
      ? (element(b, "description") ?? "")
      : (element(b, "content") ?? element(b, "summary") ?? "");
    items.push({ title, link: link || null, guid: guid || null, at, category, text });
  }
  return items;
}

const PLANNED_PREFIX = /^\s*scheduled maintenance\s*:\s*/i;
const RUNNING_PREFIX = /^\s*maintenance\s*:\s*/i;

/** The title without Better Stack's maintenance prefixes (it can repeat one already in the title). */
export function cleanTitle(title: string): string {
  let t = title;
  for (let i = 0; i < 3; i++) {
    const next = t.replace(PLANNED_PREFIX, "").replace(RUNNING_PREFIX, "");
    if (next === t) break;
    t = next;
  }
  t = t.trim();
  return t.length > TITLE_MAX ? `${t.slice(0, TITLE_MAX - 1).trimEnd()}…` : t;
}

/**
 * The product's names a template lead can carry, one list (this edge serves Academorix only). Every
 * template title and text starts with "{product}: ", and apps/academorix/docs/src/internal/runbooks/status-page-templates.md writes
 * {product} in Latin script in English text and in Arabic script inside Arabic text (owner, 1 Dec 2026;
 * ACA-2947), so an Arabic-first post opens "أكاديموريكس: ". A name is matched whole and ignoring case.
 */
export const PRODUCT_LEADS: readonly string[] = ["Academorix", "أكاديموريكس"];

/**
 * What follows the name in a lead. The templates use the ASCII colon in both languages (English and
 * Arabic alike); add a separator here only when the templates start using it.
 */
export const LEAD_SEPARATORS: readonly string[] = [":"];

/** Direction and format marks an editor can put around Arabic text (LRM, RLM, ALM, embeddings, isolates, BOM). */
const MARKS = "\\u200e\\u200f\\u061c\\u202a-\\u202e\\u2066-\\u2069\\ufeff";
const LEADING_MARKS = new RegExp(`^[\\s${MARKS}]+`, "u");

const escapeRe = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const GAP = `[\\s${MARKS}]*`;

/** "{product}: " for any name in PRODUCT_LEADS and any separator in LEAD_SEPARATORS, marks and spaces around them. */
const PRODUCT_LEAD = new RegExp(
  `^${GAP}(?:${PRODUCT_LEADS.map(escapeRe).join("|")})${GAP}(?:${LEAD_SEPARATORS.map(escapeRe).join("|")})${GAP}`,
  "iu",
);

/**
 * A title with its leads taken off: Better Stack's maintenance prefixes and the template's
 * "{product}: ", in any order (Better Stack can repeat a prefix already in the title).
 */
export function titleBody(title: string): string {
  let t = title.replace(LEADING_MARKS, "");
  for (let i = 0; i < 4; i++) {
    const next = t
      .replace(PLANNED_PREFIX, "")
      .replace(RUNNING_PREFIX, "")
      .replace(PRODUCT_LEAD, "");
    if (next === t) break;
    t = next;
  }
  return t.trim();
}

/**
 * An update's text with its lead taken off: direction marks and the template's "{product}: " (either
 * name in PRODUCT_LEADS). Only the opening is read; the English and Arabic texts follow each other in
 * one post (the rules say English first, and an Arabic-first post closes the same way).
 */
export function textBody(text: string): string {
  let t = text.replace(LEADING_MARKS, "");
  for (let i = 0; i < 3; i++) {
    const next = t.replace(PRODUCT_LEAD, "").replace(LEADING_MARKS, "");
    if (next === t) break;
    t = next;
  }
  return t;
}

/**
 * Signal (a), the closing templates' title prefixes (CTO ruling, ACA-2938 r2). Every status post comes
 * from the approved templates (apps/academorix/docs/src/internal/runbooks/status-page-templates.md), so a report is closed when its
 * newest post's TITLE starts with one of these, read after its leads (titleBody):
 *   - section 4, Resolved: "Resolved:" / "تم حل";
 *   - section 6, Maintenance completed: "Maintenance complete" / "اكتملت الصيانة".
 */
export const CLOSING_PREFIXES: readonly RegExp[] = [
  /^resolved\s*:/i,
  /^تم حل/,
  /^maintenance complete(?:d)?\b/i,
  /^اكتملت الصيانة/,
];

/**
 * Signal (b), the closing templates' fixed opening words (CTO ruling, ACA-2938 r3): a report is also
 * closed when its newest update's TEXT OPENS with one of these, read after its lead (textBody):
 *   - section 4, Resolved: "The problem with {affected} is resolved" / "تم حل المشكلة في";
 *   - section 6, Maintenance completed: "The planned maintenance is complete" / "اكتملت الصيانة المجدولة".
 * Only these fixed words at the very start of the text count, never free text: "resolved" later in a
 * sentence, or the words after another opening, close nothing. In the English resolve sentence the
 * {affected} part is up to 120 characters within the first sentence and holds no "is" of its own, so
 * "The problem with sign-in is not resolved" stays open. src/status.test.ts fills every template in the
 * templates file and checks that only sections 4 and 6 close, so a change to the approved wording
 * fails a test instead of leaving banners up.
 */
export const CLOSING_OPENINGS: readonly RegExp[] = [
  /^the problem with (?:(?!\bis\b)[^.!?\n]){1,120}? is resolved\b/i,
  /^تم حل المشكلة في(?![\p{L}\p{M}])/u,
  /^the planned maintenance is complete\b/i,
  /^اكتملت الصيانة المجدولة(?![\p{L}\p{M}])/u,
];

/** Whether an update closes its report: (a) its title's prefix OR (b) its text's opening words. */
export const closes = (item: FeedItem): boolean => {
  const t = titleBody(item.title);
  if (CLOSING_PREFIXES.some((re) => re.test(t))) return true;
  const x = textBody(item.text);
  return CLOSING_OPENINGS.some((re) => re.test(x));
};

/** The report an item belongs to: its link on the status page without the update's anchor. */
function reportKey(item: FeedItem): string | null {
  const raw = item.link ?? item.guid;
  if (!raw) return null;
  return raw.replace(/#.*$/, "").replace(/\/+$/, "");
}

/** The report's public path (`incident/123`) when its link is on the status page, else null. */
function publicPath(key: string, statusOrigin: string): string | null {
  try {
    const u = new URL(key);
    if (u.origin !== statusOrigin) return null;
    const p = u.pathname.replace(/^\/+|\/+$/g, "");
    return /^[a-z-]+\/[A-Za-z0-9_-]{1,64}$/.test(p) ? p : null;
  } catch {
    return null;
  }
}

const isMaintenance = (item: FeedItem, key: string): boolean =>
  /maintenance/i.test(item.category) ||
  PLANNED_PREFIX.test(item.title) ||
  RUNNING_PREFIX.test(item.title) ||
  /\/maintenance\//i.test(key);

interface Open {
  readonly state: "incident" | "maintenance";
  readonly phase: MaintenancePhase | null;
  readonly title: string;
  readonly start: number;
  readonly latest: number;
  readonly path: string | null;
}

/**
 * The status file for a feed's items at `now`. `statusUrl` is the status page (`https://status.…`);
 * only links on it are handed on, anything else points at the page itself.
 */
export function statusFromItems(
  items: readonly FeedItem[],
  now: number,
  statusUrl: string,
  checkedAt: string | null = new Date(now).toISOString(),
): StatusFile {
  let origin: string;
  try {
    origin = new URL(statusUrl).origin;
  } catch {
    return operational(statusUrl, checkedAt);
  }
  const reports = new Map<string, FeedItem[]>();
  for (const item of items) {
    const key = reportKey(item);
    if (!key || item.at === null) continue;
    const list = reports.get(key);
    if (list) list.push(item);
    else reports.set(key, [item]);
  }
  const open: Open[] = [];
  for (const [key, list] of reports) {
    const sorted = [...list].sort((a, b) => b.at! - a.at!);
    const latest = sorted[0]!;
    if (closes(latest)) continue;
    const maintenance = sorted.some((i) => isMaintenance(i, key));
    const phase: MaintenancePhase | null = maintenance
      ? PLANNED_PREFIX.test(latest.title)
        ? "planned"
        : "running"
      : null;
    const quiet =
      phase === "planned"
        ? PLANNED_QUIET_MS
        : phase === "running"
          ? RUNNING_QUIET_MS
          : INCIDENT_QUIET_MS;
    if (now - latest.at! > quiet) continue;
    open.push({
      state: maintenance ? "maintenance" : "incident",
      phase,
      title: cleanTitle(latest.title),
      start: sorted[sorted.length - 1]!.at!,
      latest: latest.at!,
      path: publicPath(key, origin),
    });
  }
  // An incident before maintenance under way before maintenance to come; the newest first in each.
  const rank = (o: Open) => (o.state === "incident" ? 0 : o.phase === "running" ? 1 : 2);
  open.sort((a, b) => rank(a) - rank(b) || b.latest - a.latest);
  const top = open[0];
  if (!top) return operational(statusUrl, checkedAt);
  return {
    v: 1,
    state: top.state,
    phase: top.phase,
    title: top.title || null,
    start: new Date(top.start).toISOString(),
    end: null,
    url: top.path ? `${origin}/${top.path}` : statusUrl,
    id: top.path,
    checkedAt,
  };
}

/** A feed's text → the status file, or null when the text is not a feed (keep the last answer). */
export function parseStatusFeed(xml: string, now: number, statusUrl: string): StatusFile | null {
  const items = readFeed(xml);
  return items === null ? null : statusFromItems(items, now, statusUrl);
}

/** A stored status file, or null when it is absent or not one this code wrote. */
export function parseStoredStatus(raw: string | null): StatusFile | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as Partial<StatusFile> | null;
    if (!v || v.v !== 1) return null;
    if (v.state !== "operational" && v.state !== "incident" && v.state !== "maintenance")
      return null;
    if (typeof v.url !== "string") return null;
    const str = (x: unknown) => (typeof x === "string" ? x : null);
    return {
      v: 1,
      state: v.state,
      phase: v.phase === "planned" || v.phase === "running" ? v.phase : null,
      title: str(v.title),
      start: str(v.start),
      end: str(v.end),
      url: v.url,
      id: str(v.id),
      checkedAt: str(v.checkedAt),
    };
  } catch {
    return null;
  }
}

/** Whether two answers say the same thing (the read time aside): the cron writes only a change. */
export const sameStatus = (a: StatusFile | null, b: StatusFile): boolean =>
  a !== null &&
  a.state === b.state &&
  a.phase === b.phase &&
  a.title === b.title &&
  a.start === b.start &&
  a.end === b.end &&
  a.url === b.url &&
  a.id === b.id;
