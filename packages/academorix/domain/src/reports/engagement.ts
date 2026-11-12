/**
 * Engagement figures (ANALYTICS.md section 8, row 2.20): how fast families are answered and read,
 * whether notifications arrive, whether announcements are read and whether families open the
 * app. Pure: owners hand over counts and timestamps only (never a body, title, name or id of a
 * child), and each function answers a half-open window `[from, to)` of ISO timestamps (ISO
 * strings compare as text). A figure with nothing countable is null, never zero.
 */

/** The median of a list (null when empty); the mean of the two middle values for an even count. */
export function median(values: readonly number[]): number | null {
  if (!values.length) return null;
  const v = [...values].sort((a, b) => a - b);
  const mid = Math.floor(v.length / 2);
  return v.length % 2 ? v[mid]! : (v[mid - 1]! + v[mid]!) / 2;
}

// --- message response time (`comm.response_time`) -----------------------------------------------

/** One message as the response metric sees it: no body, no names. */
export interface ThreadMessageFact {
  threadId: string;
  /** `staff`, `guardian` or `athlete`; anything else (a system note) is ignored. */
  senderKind: string;
  /** ISO timestamp. */
  sentAt: string;
}

/** A family message that opened an episode, and the first staff reply after it (null = waiting). */
export interface ResponseEpisode {
  askedAt: string;
  answeredAt: string | null;
}

const isFamily = (k: string) => k === "guardian" || k === "athlete";

/**
 * Per thread, in time order: a family message opens an episode when none is open; the next staff
 * message closes it. Further family messages inside an open episode don't restart the clock.
 */
export function responseEpisodes(messages: readonly ThreadMessageFact[]): ResponseEpisode[] {
  const byThread = new Map<string, ThreadMessageFact[]>();
  for (const m of messages) byThread.set(m.threadId, [...(byThread.get(m.threadId) ?? []), m]);
  const out: ResponseEpisode[] = [];
  for (const ms of byThread.values()) {
    ms.sort((a, b) => a.sentAt.localeCompare(b.sentAt));
    let open: ResponseEpisode | null = null;
    for (const m of ms) {
      if (isFamily(m.senderKind)) {
        if (!open) {
          open = { askedAt: m.sentAt, answeredAt: null };
          out.push(open);
        }
      } else if (m.senderKind === "staff" && open) {
        open.answeredAt = m.sentAt;
        open = null;
      }
    }
  }
  return out;
}

export interface ResponseTime {
  /** Median seconds from ask to first reply over answered episodes; null with none. */
  medianSeconds: number | null;
  answered: number;
  /** Episodes still waiting for a reply. */
  waiting: number;
}

/** Episodes opened with `from <= askedAt < to`. */
export function responseTime(
  episodes: readonly ResponseEpisode[],
  from: string,
  to: string,
): ResponseTime {
  const inWindow = episodes.filter((e) => e.askedAt >= from && e.askedAt < to);
  const seconds = inWindow
    .filter((e) => e.answeredAt !== null)
    .map((e) => Math.max(0, (Date.parse(e.answeredAt!) - Date.parse(e.askedAt)) / 1000));
  return {
    medianSeconds: median(seconds),
    answered: seconds.length,
    waiting: inWindow.length - seconds.length,
  };
}

// --- message read time (`comm.message_read_time`) -----------------------------------------------

/** A staff message and the first time a family member read it. */
export interface MessageReadFact {
  sentAt: string;
  readAt: string;
}

export interface ReadTime {
  /** Median seconds from sent to first family read; null with none. */
  medianSeconds: number | null;
  read: number;
}

/** Messages sent with `from <= sentAt < to`. */
export function readTime(reads: readonly MessageReadFact[], from: string, to: string): ReadTime {
  const seconds = reads
    .filter((r) => r.sentAt >= from && r.sentAt < to)
    .map((r) => Math.max(0, (Date.parse(r.readAt) - Date.parse(r.sentAt)) / 1000));
  return { medianSeconds: median(seconds), read: seconds.length };
}

// --- notification delivery (`comm.notification_delivery`, `comm.notification_failures`) -------

/** A group of deliveries sharing a channel, a status and a UTC day. */
export interface DeliveryFact {
  channel: string;
  status: string;
  /** ISO timestamp inside the group's UTC day. */
  at: string;
  count: number;
}

/** Provider accepted it (and maybe confirmed it). */
const DELIVERED = new Set(["sent", "delivered", "opened", "read"]);
/** Provider refused it. */
const FAILED = new Set(["failed", "bounced"]);

export interface ChannelDelivery {
  channel: string;
  /** Delivered plus failed: `queued` (not tried yet) and `skipped` (not configured) don't count. */
  attempted: number;
  delivered: number;
  failed: number;
  /** delivered ÷ attempted, 0-1; null with no attempts. */
  rate: number | null;
}

/** Per channel, for deliveries with `from <= at < to`; sorted by channel. */
export function deliveryOutcomes(
  deliveries: readonly DeliveryFact[],
  from: string,
  to: string,
): ChannelDelivery[] {
  const by = new Map<string, { delivered: number; failed: number }>();
  for (const d of deliveries) {
    if (d.at < from || d.at >= to) continue;
    const ok = DELIVERED.has(d.status);
    if (!ok && !FAILED.has(d.status)) continue;
    const row = by.get(d.channel) ?? { delivered: 0, failed: 0 };
    if (ok) row.delivered += d.count;
    else row.failed += d.count;
    by.set(d.channel, row);
  }
  return [...by]
    .map(([channel, r]) => {
      const attempted = r.delivered + r.failed;
      return {
        channel,
        attempted,
        delivered: r.delivered,
        failed: r.failed,
        rate: attempted ? r.delivered / attempted : null,
      };
    })
    .sort((a, b) => a.channel.localeCompare(b.channel));
}

/** All channels together. */
export function overallDelivery(channels: readonly ChannelDelivery[]): ChannelDelivery {
  const delivered = channels.reduce((n, c) => n + c.delivered, 0);
  const failed = channels.reduce((n, c) => n + c.failed, 0);
  const attempted = delivered + failed;
  return {
    channel: "all",
    attempted,
    delivered,
    failed,
    rate: attempted ? delivered / attempted : null,
  };
}

// --- announcement reads (`comm.announcement_read_rate`) ----------------------------------------

/** One sent announcement: how many members it reached and how many of them read it. */
export interface AnnouncementReadFact {
  /** ISO timestamp it was sent. */
  sentAt: string;
  recipients: number;
  /** Distinct recipients with a read receipt (never more than `recipients`). */
  readers: number;
}

export interface AnnouncementReads {
  announcements: number;
  recipients: number;
  readers: number;
  /** readers ÷ recipients over every announcement sent in the window, 0-1; null with none. */
  rate: number | null;
}

/** Announcements sent with `from <= sentAt < to`. */
export function announcementReadRate(
  items: readonly AnnouncementReadFact[],
  from: string,
  to: string,
): AnnouncementReads {
  const xs = items.filter((a) => a.sentAt >= from && a.sentAt < to && a.recipients > 0);
  const recipients = xs.reduce((n, a) => n + a.recipients, 0);
  const readers = xs.reduce((n, a) => n + Math.min(a.readers, a.recipients), 0);
  return {
    announcements: xs.length,
    recipients,
    readers,
    rate: recipients ? readers / recipients : null,
  };
}

// --- app-active families (`comm.app_active_families`) ----------------------------------------

export interface AppActiveFamilies {
  families: number;
  active: number;
  /** active ÷ families, 0-1; null with no families. */
  rate: number | null;
}

/** Guardians (ids) that appear among the members with an app session in the window. */
export function appActiveFamilies(
  guardianIds: readonly string[],
  activeUserIds: readonly string[],
): AppActiveFamilies {
  const families = new Set(guardianIds);
  const seen = new Set(activeUserIds);
  let active = 0;
  for (const g of families) if (seen.has(g)) active++;
  return { families: families.size, active, rate: families.size ? active / families.size : null };
}
