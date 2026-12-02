/**
 * ICS subscription feeds (RFC 5545) — one-way, no OAuth. One feed per family,
 * athlete, coach or team; Google, Apple and Outlook all subscribe to a URL.
 *
 * - The URL carries a revocable, unguessable token. Only its hash and last four
 *   characters are stored; the token itself is shown once, at creation.
 * - A feed carries no child PII beyond a first name: summaries are built from
 *   team + session kind, with the athlete's first name on family/athlete feeds.
 * - Events are emitted as UTC instants (one VEVENT per occurrence), so no
 *   VTIMEZONE is needed and DST can't drift between calendar apps.
 */
import type { Id, Iso } from "../ids";

export type FeedOwner =
  | { kind: "family"; userId: Id<"user"> }
  | { kind: "athlete"; athleteId: Id<"athlete"> }
  | { kind: "coach"; staffId: Id<"staff"> }
  | { kind: "team"; teamId: Id<"team"> };

export type FeedOwnerKind = FeedOwner["kind"];

export interface CalendarFeed {
  id: Id<"calendarFeed">;
  owner: FeedOwner;
  /** "Adam's sessions", "U10 Boys", "My coaching". */
  label: string;
  createdAt: Iso;
  createdBy: Id<"user">;
  revokedAt: Iso | null;
  /** The token's last 4 characters, so a person can tell two links apart. */
  tokenHint: string;
  lastFetchedAt: Iso | null;
  /**
   * The feed was fetched on its old path-form URL lately (trace leak f2): the app asks the family to
   * "Update your calendar link" before the old form stops on 2027-01-31.
   */
  oldLink?: boolean;
}

export const feedIsActive = (f: Pick<CalendarFeed, "revokedAt">) => f.revokedAt === null;

/** The query parameter of a feed URL that carries its token. */
export const FEED_TOKEN_PARAM = "t";

/**
 * `https://cal.academorix.app/feeds/cal_….ics?t=<token>` — the token rides the QUERY of the feed's
 * sensitive endpoint, never a path segment (ACA-2952 trace leak f2, CTO 1 Dec 2026: Encore records
 * the URL path of every request, and keeps no query on a sensitive endpoint). Calendar apps can
 * only GET a URL, so the query is the one place left. The old path form
 * (`/feeds/cal_…/<token>.ics`, `legacyFeedUrl`) keeps serving until 2027-01-31.
 */
export function feedUrl(baseUrl: string, feedId: Id<"calendarFeed">, token: string): string {
  return `${baseUrl.replace(/\/$/, "")}/feeds/${feedId}.ics?${FEED_TOKEN_PARAM}=${encodeURIComponent(token)}`;
}

/** The old path form of a feed URL (subscriptions made before trace leak f2); served to 2027-01-31. */
export function legacyFeedUrl(baseUrl: string, feedId: Id<"calendarFeed">, token: string): string {
  return `${baseUrl.replace(/\/$/, "")}/feeds/${feedId}/${token}.ics`;
}

/** The `webcal://` form Apple Calendar and Outlook open directly. */
export function webcalUrl(httpsUrl: string): string {
  return httpsUrl.replace(/^https?:\/\//, "webcal://");
}

/** Google Calendar's "add by URL" link for a feed. */
export function googleSubscribeUrl(httpsUrl: string): string {
  return `https://calendar.google.com/calendar/r?cid=${encodeURIComponent(webcalUrl(httpsUrl))}`;
}

/** "Adam Haddad" → "Adam". Feeds never carry a child's family name. */
export function firstNameOnly(name: string): string {
  return name.trim().split(/\s+/)[0] ?? "";
}

export function tokenHint(token: string): string {
  return token.slice(-4);
}

// --- ICS ---------------------------------------------------------------------------

export interface IcsEvent {
  /** Stable across edits — `evt_…@academorix.app`. */
  uid: string;
  start: Iso;
  end: Iso;
  summary: string;
  location?: string | null;
  description?: string | null;
  status: "CONFIRMED" | "TENTATIVE" | "CANCELLED";
  /** Bumped on every change so clients replace their copy. */
  sequence: number;
  updatedAt: Iso;
  categories?: readonly string[];
}

export interface IcsCalendar {
  name: string;
  /** Shown by some clients; the events themselves are UTC. */
  timeZone: string;
  events: readonly IcsEvent[];
  now: Date;
  /** Suggested refresh (clients may ignore it). Default 60. */
  refreshMinutes?: number;
  productId?: string;
  /** PUBLISH for feeds and invitations; CANCEL for a cancelled session's attachment. Default PUBLISH. */
  method?: "PUBLISH" | "CANCEL";
}

/** Escapes TEXT values (RFC 5545 §3.3.11). */
export function icsEscape(value: string): string {
  return value
    .replace(/\\/g, "\\\\")
    .replace(/\r?\n/g, "\\n")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,");
}

/** Folds a content line to 75 octets (UTF-8 safe), continuation lines start with a space. */
export function foldLine(line: string): string {
  const enc = new TextEncoder();
  if (enc.encode(line).length <= 75) return line;
  const out: string[] = [];
  let cur = "";
  let size = 0;
  for (const ch of line) {
    const n = enc.encode(ch).length;
    const limit = out.length === 0 ? 75 : 74;
    if (size + n > limit) {
      out.push(cur);
      cur = "";
      size = 0;
    }
    cur += ch;
    size += n;
  }
  out.push(cur);
  return out.join("\r\n ");
}

/** `2026-10-12T13:00:00.000Z` → `20261012T130000Z`. */
export function icsDateTime(iso: Iso | Date): string {
  const d = typeof iso === "string" ? new Date(iso) : iso;
  return d
    .toISOString()
    .replace(/[-:]/g, "")
    .replace(/\.\d{3}/, "");
}

/** A complete VCALENDAR document with CRLF line endings. */
export function buildIcs(cal: IcsCalendar): string {
  const lines: string[] = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    `PRODID:${cal.productId ?? "-//Academorix//Schedule//EN"}`,
    "CALSCALE:GREGORIAN",
    `METHOD:${cal.method ?? "PUBLISH"}`,
    `X-WR-CALNAME:${icsEscape(cal.name)}`,
    `X-WR-TIMEZONE:${cal.timeZone}`,
    `REFRESH-INTERVAL;VALUE=DURATION:PT${cal.refreshMinutes ?? 60}M`,
    `X-PUBLISHED-TTL:PT${cal.refreshMinutes ?? 60}M`,
  ];
  const stamp = icsDateTime(cal.now);
  for (const e of [...cal.events].sort((a, b) => a.start.localeCompare(b.start))) {
    lines.push(
      "BEGIN:VEVENT",
      `UID:${e.uid}`,
      `DTSTAMP:${stamp}`,
      `DTSTART:${icsDateTime(e.start)}`,
      `DTEND:${icsDateTime(e.end)}`,
      `SUMMARY:${icsEscape(e.summary)}`,
    );
    if (e.location) lines.push(`LOCATION:${icsEscape(e.location)}`);
    if (e.description) lines.push(`DESCRIPTION:${icsEscape(e.description)}`);
    if (e.categories?.length) lines.push(`CATEGORIES:${e.categories.map(icsEscape).join(",")}`);
    lines.push(
      `STATUS:${e.status}`,
      `SEQUENCE:${e.sequence}`,
      `LAST-MODIFIED:${icsDateTime(e.updatedAt)}`,
      "TRANSP:OPAQUE",
      "END:VEVENT",
    );
  }
  lines.push("END:VCALENDAR");
  return lines.map(foldLine).join("\r\n") + "\r\n";
}

export interface FeedSession {
  id: string;
  start: Iso;
  end: Iso;
  status: "scheduled" | "cancelled" | "completed";
  kindLabel: string;
  teamName: string;
  venue: string | null;
  version: number;
  updatedAt: Iso;
  /** First names of the owner's children in this session (family / athlete feeds only). */
  firstNames?: readonly string[];
}

/**
 * Builds the feed's VEVENTs. Summaries are "Adam · U10 Boys training"; the
 * description holds nothing personal beyond the owner's children's first names.
 */
export function feedEvents(
  sessions: readonly FeedSession[],
  domain = "academorix.app",
): IcsEvent[] {
  return sessions.map((s) => {
    const names = (s.firstNames ?? []).map(firstNameOnly).filter(Boolean);
    const who = names.length ? `${names.join(" & ")} · ` : "";
    return {
      uid: `${s.id}@${domain}`,
      start: s.start,
      end: s.end,
      summary: `${who}${s.teamName} ${s.kindLabel.toLowerCase()}`,
      location: s.venue,
      description: s.status === "cancelled" ? "Cancelled" : null,
      status: s.status === "cancelled" ? "CANCELLED" : "CONFIRMED",
      sequence: s.version,
      updatedAt: s.updatedAt,
      categories: [s.kindLabel],
    };
  });
}

/** Default feed label for an owner. */
export function feedLabel(owner: FeedOwner, name: string): string {
  switch (owner.kind) {
    case "family":
      return "Family schedule";
    case "athlete":
      return `${firstNameOnly(name)}'s sessions`;
    case "coach":
      return "My coaching";
    case "team":
      return name;
  }
}

// --- Add to calendar (one event: email attachment + links) ----------------------------

export interface CalendarLinkEvent {
  title: string;
  start: Iso;
  end: Iso;
  location?: string | null;
  description?: string | null;
}

/** "Add to Google / Outlook" links for one event; Apple Calendar opens the `.ics` attachment. */
export function addToCalendarLinks(e: CalendarLinkEvent): { google: string; outlook: string } {
  const q = (o: Record<string, string>) =>
    Object.entries(o)
      .map(([k, v]) => `${k}=${encodeURIComponent(v)}`)
      .join("&");
  return {
    google: `https://calendar.google.com/calendar/render?${q({
      action: "TEMPLATE",
      text: e.title,
      dates: `${icsDateTime(e.start)}/${icsDateTime(e.end)}`,
      location: e.location ?? "",
      details: e.description ?? "",
    })}`,
    outlook: `https://outlook.live.com/calendar/0/deeplink/compose?${q({
      path: "/calendar/action/compose",
      rru: "addevent",
      subject: e.title,
      startdt: new Date(e.start).toISOString(),
      enddt: new Date(e.end).toISOString(),
      location: e.location ?? "",
      body: e.description ?? "",
    })}`,
  };
}
