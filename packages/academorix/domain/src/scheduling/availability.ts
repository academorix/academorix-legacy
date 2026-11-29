/**
 * Coach availability from synced staff calendars (Google Calendar API /
 * Microsoft Graph). We read **free/busy only** — a block has a start, an end
 * and nothing else. Titles, attendees and locations never enter the system;
 * `toFreeBusy` is the one door provider data comes through and it drops them.
 */
import type { Id, Iso } from "../core/ids";

export type CalendarProvider = "google" | "microsoft";

export const CALENDAR_PROVIDERS: readonly CalendarProvider[] = ["google", "microsoft"];

export const PROVIDER_LABEL: Readonly<Record<CalendarProvider, string>> = {
  google: "Google Calendar",
  microsoft: "Microsoft Outlook",
};

/** A busy interval on a staff member's own calendar. No title — by type. */
export interface FreeBusyBlock {
  staffId: Id<"staff">;
  start: Iso;
  end: Iso;
  provider: CalendarProvider;
}

/**
 * Normalises a provider free/busy response. Accepts anything with start/end,
 * keeps only the times, drops invalid or empty ranges, merges overlaps.
 */
export function toFreeBusy(
  staffId: Id<"staff">,
  provider: CalendarProvider,
  raw: readonly { start: string; end: string }[],
): FreeBusyBlock[] {
  const blocks = raw
    .map((r) => ({ start: Date.parse(r.start), end: Date.parse(r.end) }))
    .filter((r) => Number.isFinite(r.start) && Number.isFinite(r.end) && r.end > r.start)
    .map((r) => ({
      staffId,
      provider,
      start: new Date(r.start).toISOString(),
      end: new Date(r.end).toISOString(),
    }));
  return mergeBusy(blocks);
}

/** Merges overlapping / touching blocks per staff member (sorted by start). */
export function mergeBusy(blocks: readonly FreeBusyBlock[]): FreeBusyBlock[] {
  const byStaff = new Map<string, FreeBusyBlock[]>();
  for (const b of blocks) byStaff.set(b.staffId, [...(byStaff.get(b.staffId) ?? []), b]);
  const out: FreeBusyBlock[] = [];
  for (const list of byStaff.values()) {
    const sorted = [...list].sort((a, b) => a.start.localeCompare(b.start));
    let cur: FreeBusyBlock | null = null;
    for (const b of sorted) {
      if (cur && b.start <= cur.end) {
        if (b.end > cur.end)
          cur = { staffId: cur.staffId, provider: cur.provider, start: cur.start, end: b.end };
      } else {
        if (cur) out.push(cur);
        cur = { staffId: b.staffId, provider: b.provider, start: b.start, end: b.end };
      }
    }
    if (cur) out.push(cur);
  }
  return out.sort((a, b) => a.start.localeCompare(b.start) || a.staffId.localeCompare(b.staffId));
}

/** Blocks for `staffId` overlapping [start, end). */
export function busyOverlapping(
  staffId: Id<"staff">,
  start: Iso,
  end: Iso,
  blocks: readonly FreeBusyBlock[],
): FreeBusyBlock[] {
  const s = new Date(start).toISOString();
  const e = new Date(end).toISOString();
  return blocks.filter((b) => b.staffId === staffId && b.start < e && s < b.end);
}

/** Free windows of at least `minMinutes` for `staffId` inside [from, to). */
export function freeWindows(
  staffId: Id<"staff">,
  from: Iso,
  to: Iso,
  blocks: readonly FreeBusyBlock[],
  minMinutes = 30,
): { start: Iso; end: Iso }[] {
  const out: { start: Iso; end: Iso }[] = [];
  let cursor = new Date(from).toISOString();
  const stop = new Date(to).toISOString();
  for (const b of mergeBusy(busyOverlapping(staffId, from, to, blocks))) {
    if (b.start > cursor) out.push({ start: cursor, end: b.start < stop ? b.start : stop });
    if (b.end > cursor) cursor = b.end;
  }
  if (cursor < stop) out.push({ start: cursor, end: stop });
  return out.filter((w) => (Date.parse(w.end) - Date.parse(w.start)) / 60_000 >= minMinutes);
}

/**
 * Coach availability exceptions (spec 057 C5 / V.27): whole local days a coach is away. They are
 * stored as busy blocks (provider `exception`), so the planner's conflict check and private-session
 * booking route around them like a synced calendar or approved leave.
 */
// A literal union (not `typeof …[number]`): Encore's parser reads this type on the wire.
export type AvailabilityExceptionReason = "leave" | "tournament" | "other";
export const AVAILABILITY_EXCEPTION_REASONS: readonly AvailabilityExceptionReason[] = [
  "leave",
  "tournament",
  "other",
];
/** The longest single exception, in days. */
export const AVAILABILITY_EXCEPTION_MAX_DAYS = 120;

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const isDay = (d: string) =>
  DAY_RE.test(d) && new Date(`${d}T00:00:00Z`).toISOString().slice(0, 10) === d;

/** Problems with an exception (empty when valid). `today` is the academy's local date. */
export function exceptionProblems(
  e: { from: string; until: string; reason: string },
  today: string,
): string[] {
  if (!isDay(e.from) || !isDay(e.until)) return ["Dates are YYYY-MM-DD"];
  const out: string[] = [];
  if (!(AVAILABILITY_EXCEPTION_REASONS as readonly string[]).includes(e.reason))
    out.push("Reason is leave, tournament or other");
  if (e.until < e.from) out.push("The last day is before the first");
  if (e.until < today) out.push("The exception is already over");
  const days =
    (Date.parse(`${e.until}T00:00:00Z`) - Date.parse(`${e.from}T00:00:00Z`)) / 86_400_000 + 1;
  if (days > AVAILABILITY_EXCEPTION_MAX_DAYS)
    out.push(`An exception is at most ${AVAILABILITY_EXCEPTION_MAX_DAYS} days`);
  return out;
}

/** Whether a busy block came from the coach's own calendar (vs. leave or an exception). */
export const isCalendarBusy = (b: { provider: string }): boolean =>
  (CALENDAR_PROVIDERS as readonly string[]).includes(b.provider);

// --- connections -----------------------------------------------------------------------

export type CalendarLinkStatus = "connected" | "needs_reauth" | "disconnected";

/** A staff member's link to their own calendar. OAuth tokens live server-side only. */
export interface CalendarLink {
  id: Id<"calendarLink">;
  staffId: Id<"staff">;
  provider: CalendarProvider;
  status: CalendarLinkStatus;
  /** Masked account, e.g. "o•••@gmail.com". */
  accountHint: string;
  connectedAt: Iso | null;
  lastSyncedAt: Iso | null;
  /** We write this coach's sessions into their calendar. */
  pushSessions: boolean;
  /** We read free/busy for availability. */
  readFreeBusy: boolean;
  /** Provider push channel (Google watch / Graph subscription) renewal due. */
  channelExpiresAt: Iso | null;
  error: string | null;
}

/** "omar.haddad@gmail.com" → "o•••@gmail.com". */
export function maskAccount(email: string): string {
  const [user = "", domain = ""] = email.split("@");
  if (!domain) return "•••";
  return `${user.charAt(0)}•••@${domain}`;
}

/** Push channels are renewed a day before they expire. */
export function channelNeedsRenewal(
  link: Pick<CalendarLink, "channelExpiresAt" | "status">,
  now: Date,
): boolean {
  if (link.status !== "connected" || !link.channelExpiresAt) return false;
  return Date.parse(link.channelExpiresAt) - now.getTime() < 86_400_000;
}
